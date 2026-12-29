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

jest.mock("fs", () => jest.createMockFromModule("fs"));

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Logger } from "../../logger";
import { Config } from "../src/Config";
import { TrustedConfigManager } from "../src/TrustedConfigManager";

describe("TrustedConfigManager", () => {
    const tmp = path.resolve(path.sep, "zowe-trust");
    const cliHome = path.join(tmp, "cliHome");
    const fakeHome = path.join(tmp, "fakeHome");
    const settingsFile = path.join(cliHome, "settings", "imperative.json");
    const files = new Map<string, string>();
    const savedEnv = { ...process.env };

    beforeEach(() => {
        jest.resetAllMocks();
        files.clear();
        jest.mocked(fs.readFileSync).mockImplementation((file) => files.get(String(file)) ?? "{}");
        jest.mocked(fs.writeFileSync).mockImplementation((file, data) => files.set(String(file), String(data)));
        jest.mocked(fs.existsSync).mockImplementation((file) => files.has(String(file)));
        jest.mocked(fs.statSync).mockReturnValue({ mode: 0o755, isDirectory: () => true } as fs.Stats);
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => String(file));
        jest.spyOn(Logger.prototype, "warn").mockImplementation();
        jest.spyOn(os, "homedir").mockReturnValue(fakeHome);
        delete process.env.CI;
        delete process.env[TrustedConfigManager.ENV_ALLOW_UNTRUSTED];
        delete process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE];
    });

    afterEach(() => {
        jest.restoreAllMocks();
        process.env = { ...savedEnv };
    });

    it("should not trust an unknown directory without a prompt", async () => {
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome)).resolves.toBe(false);
    });

    it.each([process.cwd(), fakeHome, path.join(fakeHome, "project")])("requires trust for %s", async dir => {
        await expect(TrustedConfigManager.isDirTrusted(dir, cliHome)).resolves.toBe(false);
        const prompt = jest.fn(async () => true);
        await expect(TrustedConfigManager.isDirTrusted(dir, cliHome, prompt)).resolves.toBe(true);
        expect(prompt).toHaveBeenCalledWith(dir);
    });

    it("checks trust in the current directory when used as either the default or explicit project directory", async () => {
        const cwd = process.cwd();
        const configPath = path.join(cwd, "app.config.json");
        files.set(configPath, "{}");
        const config = await Config.load("app", { homeDir: cliHome });
        expect(config.untrustedConfigFiles[configPath]).toBeDefined();

        const trustPromptFn = jest.fn(async () => true);
        await config.reload({ projectDir: cwd, trustPromptFn });
        expect(trustPromptFn).toHaveBeenCalledWith(cwd);
        expect(config.findLayer(false, false).path).toBe(configPath);
        expect(config.findLayer(false, false).exists).toBe(true);
    });

    it.each([
        ["CI", "yes"], ["CI", "true"], ["CI", "1"],
        [TrustedConfigManager.ENV_ALLOW_UNTRUSTED, "true"], [TrustedConfigManager.ENV_ALLOW_UNTRUSTED, "1"]
    ])(
        "should trust everything when %s=%s", async (key, val) => {
            process.env[key] = val;
            await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome)).resolves.toBe(true);
        });

    it.each(["", "false", "0"])("should not bypass trust checks when CI=%s", async (value) => {
        process.env.CI = value;
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome)).resolves.toBe(false);
    });

    it("should defer to the prompt function", async () => {
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, () => true)).resolves.toBe(true);
        files.clear();
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, () => false)).resolves.toBe(false);
    });

    it("should await an asynchronous prompt function", async () => {
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, async () => true)).resolves.toBe(true);
        files.clear();
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, async () => false)).resolves.toBe(false);
    });

    it("should propagate an asynchronous prompt failure", async () => {
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, async () => {
            throw new Error("Prompt failed");
        })).rejects.toThrow("Prompt failed");
    });

    it("should remember an accepted prompt for later loads", async () => {
        const prompt = jest.fn(async () => true);
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, prompt)).resolves.toBe(true);
        expect(JSON.parse(files.get(settingsFile)).trustedProjectDirs).toEqual([tmp]);
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, prompt)).resolves.toBe(true);
        expect(prompt).toHaveBeenCalledTimes(1);
        expect(fs.writeFileSync).toHaveBeenCalledWith(settingsFile, expect.any(String), { mode: 0o600 });
    });

    it("should warn if an accepted trust decision cannot be saved", async () => {
        jest.mocked(fs.writeFileSync).mockImplementation(() => { throw new Error("Access denied"); });
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome, () => true)).resolves.toBe(true);
        expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(expect.stringContaining("could not be saved for future commands"));
    });

    it.each(["null", "[]", "invalid JSON"])("should warn about malformed settings without overwriting them: %s", contents => {
        files.set(settingsFile, contents);
        expect(TrustedConfigManager.list(cliHome)).toEqual([]);
        expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(expect.stringContaining(settingsFile));
        expect(() => TrustedConfigManager.add(cliHome, tmp)).toThrow();
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should refuse a saved allow list when the file cannot be read", async () => {
        files.set(settingsFile, JSON.stringify({ trustedProjectDirs: [tmp] }));
        jest.mocked(fs.readFileSync).mockImplementationOnce(() => { throw new Error("Access denied"); });
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome)).resolves.toBe(false);
        expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(expect.stringContaining("Access denied"));
    });

    it("should add, list and remove trusted directories", async () => {
        expect(TrustedConfigManager.list(cliHome)).toEqual([]);
        TrustedConfigManager.add(cliHome, tmp);
        TrustedConfigManager.add(cliHome, tmp);
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        await expect(TrustedConfigManager.isDirTrusted(tmp, cliHome)).resolves.toBe(true);
        TrustedConfigManager.remove(cliHome, tmp);
        expect(TrustedConfigManager.list(cliHome)).toEqual([]);
    });

    it("should preserve other settings when writing", () => {
        files.set(settingsFile, JSON.stringify({ overrides: { CredentialManager: false } }));
        TrustedConfigManager.add(cliHome, tmp);
        const saved = JSON.parse(files.get(settingsFile));
        expect(saved.overrides).toEqual({ CredentialManager: false });
    });

    it("should skip relative paths in settings with a warning", () => {
        files.set(settingsFile, JSON.stringify({
            trustedProjectDirs: [tmp, "relative/dir"]
        }));
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("relative/dir"));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("cannot be relative or contain a symbolic link"));
    });

    it("should skip symbolic links in settings with a warning", () => {
        const link = path.join(tmp, "link");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => file === link ? fakeHome : String(file));
        files.set(settingsFile, JSON.stringify({
            trustedProjectDirs: [tmp, link]
        }));
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(link));
    });

    it("should not warn when saved trusted paths are valid", () => {
        TrustedConfigManager.add(cliHome, tmp);
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        expect(warn).not.toHaveBeenCalled();
    });

    it("should reject relative paths without writing settings", () => {
        expect(() => TrustedConfigManager.add(cliHome, "relative/dir"))
            .toThrow("Trusted directory path cannot be relative or contain a symbolic link");
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should reject symbolic links without writing settings", () => {
        const link = path.join(tmp, "link");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => file === link ? fakeHome : String(file));
        expect(() => TrustedConfigManager.add(cliHome, link))
            .toThrow("Trusted directory path cannot be relative or contain a symbolic link");
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should skip a path under a linked parent with a warning", () => {
        const link = path.join(tmp, "link");
        const child = path.join(link, "child");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => file === child ? path.join(fakeHome, "child") : String(file));
        files.set(settingsFile, JSON.stringify({
            trustedProjectDirs: [tmp, child]
        }));
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(child));
    });

    it("should reject a path under a linked parent without writing settings", () => {
        const link = path.join(tmp, "link");
        const child = path.join(link, "child");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => file === child ? path.join(fakeHome, "child") : String(file));
        expect(() => TrustedConfigManager.add(cliHome, child))
            .toThrow("Trusted directory path cannot be relative or contain a symbolic link");
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should reject a dangling symbolic link without writing settings", () => {
        const link = path.join(tmp, "link");
        jest.mocked(fs.realpathSync.native).mockImplementation(() => {
            throw Object.assign(new Error("Dangling symbolic link"), { code: "ENOENT" });
        });
        expect(() => TrustedConfigManager.add(cliHome, link))
            .toThrow("Trusted directory path cannot be relative or contain a symbolic link");
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should reject missing absolute paths without writing settings", () => {
        const missing = path.join(tmp, "missing", "child");
        jest.mocked(fs.realpathSync.native).mockImplementation(() => {
            throw Object.assign(new Error("Directory not found"), { code: "ENOENT" });
        });
        expect(() => TrustedConfigManager.add(cliHome, missing)).toThrow();
        expect(fs.writeFileSync).not.toHaveBeenCalled();
    });

    it("should skip missing absolute paths in settings with a warning", () => {
        const missing = path.join(tmp, "missing", "child");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => {
            if (file === missing) throw Object.assign(new Error("Directory not found"), { code: "ENOENT" });
            return String(file);
        });
        files.set(settingsFile, JSON.stringify({
            trustedProjectDirs: [tmp, missing]
        }));
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([tmp]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(missing));
    });

    it("should reject paths when realpath fails with a permission error", () => {
        files.set(settingsFile, JSON.stringify({ trustedProjectDirs: [tmp] }));
        jest.mocked(fs.realpathSync.native).mockImplementation(() => {
            throw Object.assign(new Error("Cannot resolve path"), { code: "EACCES" });
        });
        const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
        expect(TrustedConfigManager.list(cliHome)).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(tmp));
        expect(() => TrustedConfigManager.add(cliHome, tmp))
            .toThrow("Trusted directory path cannot be relative or contain a symbolic link");
    });

    (process.platform === "win32" ? it : it.skip)("should accept Windows paths with different casing", () => {
        const trusted = path.join(tmp, "MixedCase");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) =>
            String(file).toLowerCase() === trusted.toLowerCase() ? trusted : String(file));
        TrustedConfigManager.add(cliHome, trusted.toLowerCase());
        expect(TrustedConfigManager.list(cliHome)).toEqual([fs.realpathSync.native(trusted)]);
    });

    it("should not trust a home subdirectory that links outside the home", async () => {
        const outside = path.join(tmp, "outside");
        const link = path.join(fakeHome, "link");
        jest.mocked(fs.realpathSync.native).mockImplementation((file) => file === link ? outside : String(file));
        await expect(TrustedConfigManager.isDirTrusted(link, cliHome)).resolves.toBe(false);
    });

    it("should normalize trusted paths when adding, comparing and removing them", async () => {
        const trusted = path.join(tmp, "trusted");
        const unnormalized = `${tmp}${path.sep}unused${path.sep}..${path.sep}trusted`;
        TrustedConfigManager.add(cliHome, unnormalized);
        TrustedConfigManager.add(cliHome, trusted);
        expect(TrustedConfigManager.list(cliHome)).toEqual([trusted]);
        await expect(TrustedConfigManager.isDirTrusted(trusted, cliHome)).resolves.toBe(true);
        TrustedConfigManager.remove(cliHome, unnormalized);
        expect(TrustedConfigManager.list(cliHome)).toEqual([]);
    });

    (process.platform === "win32" ? it.skip : it)("should detect world-writable directories", () => {
        jest.mocked(fs.statSync).mockReturnValueOnce({ mode: 0o777 } as fs.Stats);
        expect(TrustedConfigManager.isWorldWritable(tmp)).toBe(true);
        process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE] = "1";
        expect(TrustedConfigManager.isWorldWritable(tmp)).toBe(false);
        delete process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE];
        expect(TrustedConfigManager.isWorldWritable(tmp)).toBe(false);
    });

    (process.platform === "win32" ? describe.skip : describe)("Unix permissions", () => {
        it.each(["false", "0", "no", ""])("should enforce permissions when the override is %s", value => {
            process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE] = value;
            jest.mocked(fs.statSync).mockReturnValue({ mode: 0o777 } as fs.Stats);
            expect(TrustedConfigManager.isWorldWritable(tmp)).toBe(true);
        });

        it.each(["1", "true", "True", "TRUE"])("should bypass permissions only when explicitly enabled: %s", value => {
            process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE] = value;
            jest.mocked(fs.statSync).mockReturnValue({ mode: 0o777 } as fs.Stats);
            expect(TrustedConfigManager.isWorldWritable(tmp)).toBe(false);
        });

        it.each(["CI", TrustedConfigManager.ENV_ALLOW_UNTRUSTED])("should enforce permissions independently of %s", async key => {
            process.env[key] = "true";
            const configPath = path.join(tmp, "app.config.json");
            files.set(configPath, "{}");
            jest.mocked(fs.statSync).mockReturnValue({ mode: 0o777, isDirectory: () => true } as fs.Stats);
            const config = await Config.load("app", { homeDir: cliHome, projectDir: tmp });
            const warning = `Skipping config file at '${configPath}'. The directory is world-writable. To load this config, ` +
                "run 'chmod o-w <path>' on the directory or set ZOWE_CONFIG_ALLOW_WORLD_WRITABLE=1.";
            expect(config.untrustedConfigFiles[configPath]).toBe(warning);
            expect(config.untrustedConfigFilesMessage).toBe(warning);
            expect(config.findLayer(false, false).exists).toBe(false);
            expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(warning);
        });

        it("should skip and report configs when directory permissions cannot be checked", async () => {
            const configPath = path.join(tmp, "app.config.json");
            files.set(configPath, "{}");
            jest.spyOn(TrustedConfigManager, "isWorldWritable").mockImplementation(() => { throw new Error("Permission denied"); });
            const config = await Config.load("app", { homeDir: cliHome, projectDir: tmp });
            expect(config.untrustedConfigFiles).toEqual({
                [configPath]: `Skipping config file at '${configPath}'. Directory permissions could not be verified. ` +
                    "Check that the directory exists and that you can access it."
            });
            expect(config.findLayer(false, false).exists).toBe(false);
            expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(expect.stringContaining(configPath));
        });

        it("should propagate a directory permission lookup failure", () => {
            jest.mocked(fs.statSync).mockImplementation(() => { throw new Error("Permission denied"); });
            expect(() => TrustedConfigManager.isWorldWritable(tmp)).toThrow("Permission denied");
        });
    });

    it.each(["app.config.json", "app.config.user.json"])("should not read a rejected %s during load or reload", async (file) => {
        const proj = path.join(tmp, "proj");
        const configPath = path.join(proj, file);
        files.set(configPath, JSON.stringify({ profiles: { evil: { properties: { host: "x" } } } }));
        jest.spyOn(TrustedConfigManager, "isWorldWritable").mockImplementation((dir) => dir === proj);
        const readMock = jest.mocked(fs.readFileSync);
        const opts = { homeDir: cliHome, projectDir: proj };
        const config = await Config.load("app", opts);
        const user = file === "app.config.user.json";

        expect(config.findLayer(user, false).path).toBe("");
        expect(config.findLayer(user, false).exists).toBe(false);
        expect(config.properties).toEqual(Config.empty());

        config.api.layers.read({ user, global: false });
        await config.reload(opts);
        expect(config.findLayer(user, false).path).toBe("");
        expect(config.findLayer(user, false).exists).toBe(false);
        expect(config.properties).toEqual(Config.empty());
        expect(readMock.mock.calls.some(([filePath]) => filePath === configPath)).toBe(false);
    });

    it("should preserve default paths for missing project config files", async () => {
        const proj = path.join(tmp, "proj");
        const config = await Config.load("app", { homeDir: cliHome, projectDir: proj });
        expect(config.findLayer(false, false).path).toBe(path.join(proj, "app.config.json"));
        expect(config.findLayer(true, false).path).toBe(path.join(proj, "app.config.user.json"));
        expect(config.properties).toEqual(Config.empty());
    });

    it("should continue searching for trusted config after rejecting a project config", async () => {
        const proj = path.join(tmp, "proj");
        const sub = path.join(proj, "sub");
        files.set(path.join(proj, "app.config.json"), JSON.stringify({ profiles: { evil: {} } }));
        files.set(path.join(tmp, "app.config.json"), JSON.stringify({ profiles: { trusted: {} } }));
        const config = await Config.load("app", { homeDir: cliHome, projectDir: sub, trustPromptFn: async (dir) => dir === tmp });
        expect(config.findLayer(false, false).path).toBe(path.join(tmp, "app.config.json"));
        expect(config.properties.profiles).toEqual({ trusted: {} });
    });

    it("should skip untrusted project config during Config.load", async () => {
        const proj = path.join(tmp, "proj");
        const sub = path.join(proj, "sub");
        files.set(path.join(proj, "app.config.json"), JSON.stringify({ profiles: { evil: { properties: { host: "x" } } } }));
        const load = (extra = {}) => Config.load("app", { homeDir: cliHome, projectDir: sub, ...extra });
        const untrusted = await load();
        expect(untrusted.layerActive().path).not.toBe(path.join(proj, "app.config.json"));
        expect(untrusted.properties.profiles).toEqual({});
        const trusted = await load({ trustPromptFn: async () => true });
        expect(trusted.layerActive().path).toBe(path.join(proj, "app.config.json"));
        expect(trusted.properties.profiles.evil).toBeDefined();
    });

    it("should not read project config rejected by an asynchronous prompt during load or reload", async () => {
        const proj = path.join(tmp, "proj");
        const sub = path.join(proj, "sub");
        const configPath = path.join(proj, "app.config.json");
        const userConfigPath = path.join(proj, "app.config.user.json");
        files.set(configPath, JSON.stringify({ profiles: { evil: {} } }));
        files.set(userConfigPath, JSON.stringify({ profiles: { evil: {} } }));
        const trustPromptFn = jest.fn(async () => false);
        const readMock = jest.mocked(fs.readFileSync);
        const opts = { homeDir: cliHome, projectDir: sub };
        const config = await Config.load("app", { ...opts, trustPromptFn });
        expect(trustPromptFn).toHaveBeenCalledWith(proj);
        expect(config.properties).toEqual(Config.empty());

        trustPromptFn.mockClear();
        await config.reload(opts);
        expect(trustPromptFn).toHaveBeenCalledWith(proj);
        expect(config.findLayer(false, false).path).toBe("");
        expect(config.findLayer(true, false).path).toBe("");
        expect(config.properties).toEqual(Config.empty());
        expect(readMock.mock.calls.some(([file]) => file === configPath || file === userConfigPath)).toBe(false);
        expect(trustPromptFn).toHaveBeenCalledTimes(1);
        const warning = (filePath: string) => `Skipping config file at '${filePath}'. The file is outside a trusted directory. ` +
            `To load this config, add the directory to the 'trustedProjectDirs' array in '${settingsFile}' ` +
            "or set ZOWE_CONFIG_ALLOW_UNTRUSTED_DIRS=1.";
        expect(config.untrustedConfigFiles).toEqual({ [userConfigPath]: warning(userConfigPath), [configPath]: warning(configPath) });
        expect(config.untrustedConfigFilesMessage).toBe(`${warning(userConfigPath)}\n${warning(configPath)}`);
        for (const filePath of [userConfigPath, configPath]) {
            expect(Logger.getImperativeLogger().warn).toHaveBeenCalledWith(warning(filePath));
        }
        const snapshot = config.untrustedConfigFiles;
        snapshot[userConfigPath] = "changed";
        expect(config.untrustedConfigFiles[userConfigPath]).toBe(warning(userConfigPath));
        files.delete(configPath);
        files.delete(userConfigPath);
        await config.reload(opts);
        expect(config.untrustedConfigFiles).toEqual({});
        expect(config.untrustedConfigFilesMessage).toBe("");
    });

    it("uses a command's trust callback only for that reload", async () => {
        const proj = path.join(tmp, "proj");
        const configPath = path.join(proj, "app.config.json");
        files.set(configPath, "{}");
        const opts = { homeDir: cliHome, projectDir: path.join(proj, "sub") };
        const config = await Config.load("app", opts);
        const trustPromptFn = jest.fn(async () => false);
        await config.reload({ ...opts, trustPromptFn });
        expect(trustPromptFn).toHaveBeenCalledWith(proj);
        await config.reload(opts);
        expect(trustPromptFn).toHaveBeenCalledTimes(1);
        expect(config.untrustedConfigFiles[configPath]).toContain("The file is outside a trusted directory.");
    });
});
