/*
* This program and the accompanying materials are made available under the terms of the
* Eclipse Public License v2.0 which accompanies this distribution, and is available at
* https://www.eclipse.org/legal/epl-v20.html
*
* SPDX-License-Identifier: EPL-2.0
*
* Copyright Contributors to the Zowe Project.
*
*/

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ImperativeError } from "../../error";
import { Logger } from "../../logger";
import { ISettingsFile } from "../../settings/src/doc/ISettingsFile";

/**
 * Callback that asks the user whether a directory containing a project config
 * file should be trusted. Must return or resolve to true to trust the directory.
 */
export type TrustPromptFn = (dirPath: string) => boolean | Promise<boolean>;

/**
 * Manages the list of directories from which project config files may be loaded.
 * The list is stored under the `trustedProjectDirs` key in `<cliHome>/settings/imperative.json`.
 */
export class TrustedConfigManager {
    /** Set to "1" or "true" to trust all directories */
    public static readonly ENV_ALLOW_UNTRUSTED = "ZOWE_CONFIG_ALLOW_UNTRUSTED_DIRS";

    /** Set to "1" or "true" to allow loading project config from world-writable directories */
    public static readonly ENV_ALLOW_WORLD_WRITABLE = "ZOWE_CONFIG_ALLOW_WORLD_WRITABLE";

    /**
     * Check whether a directory is writable by any user. Always false on Windows
     * or if ZOWE_CONFIG_ALLOW_WORLD_WRITABLE is "1" or "true" (case insensitive).
     * Throws if directory permissions cannot be checked.
     */
    public static isWorldWritable(dirPath: string): boolean {
        const allowEnv = process.env[this.ENV_ALLOW_WORLD_WRITABLE]?.toLowerCase();
        if (process.platform === "win32" || allowEnv === "1" || allowEnv === "true") return false;
        return (fs.statSync(dirPath).mode & fs.constants.S_IWOTH) !== 0;
    }

    /**
     * Check whether a directory may be used to load project config files.
     * A directory is trusted if any of the following holds:
     *  1. CI environment variable is nonempty and neither "false" nor "0", or ZOWE_CONFIG_ALLOW_UNTRUSTED_DIRS is "1" or "true"
     *  2. It is the current working directory or the project directory chosen by the caller
     *  3. It is inside the user's home directory
     *  4. It is in the trusted directory list
     *  5. The prompt function (if provided) returns or resolves to true
     * @param dirPath Directory to check
     * @param cliHome Zowe CLI home directory containing the settings folder
     * @param promptFn Optional callback to ask the user for trust
     * @param startDir Project directory explicitly requested by the caller
     */
    public static async isDirTrusted(dirPath: string, cliHome: string, promptFn?: TrustPromptFn, startDir?: string): Promise<boolean> {
        if (this.isDirTrustedWithoutPrompt(dirPath, cliHome, startDir)) return true;
        if (promptFn == null) return false;
        const target = this.normalize(dirPath);
        if (await promptFn(dirPath) !== true) return false;
        try {
            this.add(cliHome, target);
        } catch (err) {
            Logger.getImperativeLogger().warn(`Directory '${dirPath}' is trusted for this operation, ` +
                `but could not be saved for future commands: ${err.message}`);
        }
        return true;
    }

    /**
     * Same as {@link TrustedConfigManager.isDirTrusted} but checks only rules 1-4, so it never prompts
     * and can be used from synchronous code.
     */
    public static isDirTrustedWithoutPrompt(dirPath: string, cliHome: string, startDir?: string): boolean {
        const allowEnv = process.env[this.ENV_ALLOW_UNTRUSTED]?.toLowerCase();
        const isCI = Boolean(process.env.CI && process.env.CI !== "false" && process.env.CI !== "0");
        if (isCI || allowEnv === "1" || allowEnv === "true") return true;

        const target = this.normalize(dirPath);
        if (target === this.normalize(process.cwd())) return true;
        if (startDir != null && target === this.normalize(startDir)) return true;

        const rel = path.relative(this.normalize(os.homedir()), target);
        if (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) return true;

        return this.list(cliHome).some((d) => this.normalize(d) === target);
    }

    /** List trusted directories, skipping relative paths and paths containing symbolic links with a warning. */
    public static list(cliHome: string): string[] {
        const dirs = this.readSettings(cliHome).trustedProjectDirs;
        if (dirs == null) return [];
        if (!Array.isArray(dirs)) {
            Logger.getImperativeLogger().warn("Ignoring invalid trustedProjectDirs setting: expected an array of absolute directory paths");
            return [];
        }
        return dirs.filter((d) => {
            if (typeof d !== "string") {
                Logger.getImperativeLogger().warn("Skipping invalid trustedProjectDirs entry: expected an absolute directory path string");
                return false;
            }
            if (!this.isValidPath(d)) {
                Logger.getImperativeLogger().warn(`Skipping '${d}', trusted directory path cannot be relative or contain a symbolic link`);
                return false;
            }
            return true;
        });
    }

    /**
     * Add a directory to the trusted list.
     * @throws An ImperativeError if the path is relative, contains a symbolic link, or cannot be resolved
     */
    public static add(cliHome: string, dirPath: string): void {
        if (!this.isValidPath(dirPath)) {
            throw new ImperativeError({ msg: "Trusted directory path cannot be relative or contain a symbolic link" });
        }
        const dirs = this.list(cliHome);
        const target = this.normalize(dirPath);
        if (dirs.some((d) => this.normalize(d) === target)) return;
        this.writeSettings(cliHome, { ...this.readSettings(cliHome, false), trustedProjectDirs: [...dirs, target] });
    }

    /** Remove a directory from the trusted list. */
    public static remove(cliHome: string, dirPath: string): void {
        const target = this.normalize(dirPath);
        const dirs = this.list(cliHome).filter((d) => this.normalize(d) !== target);
        this.writeSettings(cliHome, { ...this.readSettings(cliHome, false), trustedProjectDirs: dirs });
    }

    /** Require an existing absolute path with no symbolic links in any normalized component. */
    private static isValidPath(dirPath: string): boolean {
        if (!path.isAbsolute(dirPath)) return false;
        try {
            const resolved = path.resolve(dirPath);
            // path.relative accounts for case differences on Windows.
            return path.relative(resolved, fs.realpathSync.native(resolved)) === "";
        } catch {
            return false;
        }
    }

    private static normalize(dirPath: string): string {
        const resolved = path.resolve(dirPath);
        try {
            return fs.realpathSync.native(resolved);
        } catch {
            return resolved;
        }
    }

    private static settingsFile(cliHome: string): string {
        return path.join(cliHome, "settings", "imperative.json");
    }

    private static readSettings(cliHome: string, ignoreErrors = true): Partial<ISettingsFile> {
        const file = this.settingsFile(cliHome);
        try {
            const settings = JSON.parse(fs.readFileSync(file, "utf-8"));
            if (settings == null || typeof settings !== "object" || Array.isArray(settings)) {
                throw new Error("Settings must be a JSON object");
            }
            return settings;
        } catch (err) {
            if (err.code !== "ENOENT") {
                if (!ignoreErrors) throw err;
                Logger.getImperativeLogger().warn(`Unable to load trusted project directories from '${file}': ${err.message}`);
            }
            return {};
        }
    }

    private static writeSettings(cliHome: string, settings: Partial<ISettingsFile>): void {
        const file = this.settingsFile(cliHome);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 });
    }
}
