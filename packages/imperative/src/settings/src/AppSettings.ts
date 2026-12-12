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

import { deepmerge } from "deepmerge-ts";
import { existsSync } from "fs";
import { cloneDeep } from "lodash";
import { ISettingsFile } from "./doc/ISettingsFile";
import { Logger } from "../../logger";
import { ISettingsFilePersistence } from "./persistance/ISettingsFilePersistence";
import { JSONSettingsFilePersistence } from "./persistance/JSONSettingsFilePersistence";
import { IO } from "../../io";
import { ImperativeError } from "../../error";
import { ConfigUtils } from "../../config/src/ConfigUtils";

type SettingValue = string | number | boolean | Record<string, unknown>;

/**
 * This class represents settings for an Imperative CLI application that can be configured
 * by an end user by modifying a settings file. Settings are stored in {@link AppSettings#settings}
 * in a format specified by {@link ISettingsFile}.
 */
export class AppSettings {

    /**
     * Initialize
     * @param settingsFile The settings file to load from
     * @param defaults {@link ISettingsFile} Settings with default values
     */
    public static initialize(settingsFile: string, defaults: ISettingsFile): AppSettings {
        if (AppSettings.mInstance) {
            const {SettingsAlreadyInitialized} = require("./errors/index");

            throw new SettingsAlreadyInitialized();
        }

        const persistence = new JSONSettingsFilePersistence(settingsFile);

        let settings = {};
        try {
            Logger.getImperativeLogger().trace(`Attempting to load settings file: ${settingsFile}`);

            settings = persistence.read();
        } catch (up) {
            if (!existsSync(settingsFile)) {
                Logger.getImperativeLogger().trace("Executing missing file recovery.");
                IO.createDirsSyncFromFilePath(settingsFile);
                persistence.write(defaults);
            } else {
                Logger.getImperativeLogger().error("Unable to recover from load failure");
                Logger.getImperativeLogger().error(up.toString());

                throw up;
            }
        }

        const initialSettings = deepmerge(cloneDeep(defaults), settings);

        AppSettings.mInstance = new AppSettings(
            persistence,
            initialSettings as ISettingsFile,
            defaults,
        );

        Logger.getImperativeLogger().trace("Settings were loaded");

        Logger.getImperativeLogger().trace("Loaded Settings:");
        Logger.getImperativeLogger().trace(initialSettings as any);

        return AppSettings.mInstance;
    }

    /**
     * This is an internal reference to the static settings instance.
     */
    private static mInstance: AppSettings;
    /**
     * The settings loaded from the file specified in the constructor.
     */
    private readonly settings: ISettingsFile;
    private readonly persistence: ISettingsFilePersistence;
    private readonly defaults: Partial<ISettingsFile>;

    /**
     *  Constructs a new settings object
     *
     * @param persistence
     * @param initial Initial settings object
     * @param defaults Default values used by the in-memory settings view
     */
    constructor(persistence: ISettingsFilePersistence, initial: ISettingsFile, defaults: Partial<ISettingsFile> = {}) {
        this.persistence = persistence;
        this.settings = initial;
        this.defaults = cloneDeep(defaults);
    }

    /**
     * Get the singleton instance of the app settings object that was initialized
     * within the {@link AppSettings.initialize} function.
     *
     * @returns A singleton AppSettings object
     *
     * @throws {@link SettingsNotInitialized} When the settings singleton has not been initialized.
     */
    public static get instance(): AppSettings {
        if (AppSettings.mInstance == null) {
            // Throw an error imported at runtime so that we minimize file that get included
            // on startup.
            const {SettingsNotInitialized} = require("./errors/index");
            throw new SettingsNotInitialized();
        }

        return AppSettings.mInstance;
    }

    /**
     * @returns true if the app settings have been initialized
     */
    public static get initialized(): boolean {
        return !(this.mInstance == null);
    }

    /**
     * Set a settings option and save it to the settings file.
     * @param namespace {@link ISettingsFile}
     * @param key Name of a setting option to set
     * @param value
     */
    public set(namespace: keyof ISettingsFile, key: string, value: SettingValue): void {
        try {
            this.assertSafeSettingKey(`${namespace}.${key}`);
            const latest = this.readLatestSettings();
            let namespaceObj = latest[namespace];
            if (namespaceObj == null || typeof namespaceObj !== "object") {
                const cached = this.settings[namespace];
                if (namespace !== "credentialManagerOptions" && (cached == null || typeof cached !== "object")) {
                    throw new ImperativeError({msg: `Namespace ${namespace} does not exist`});
                }
                namespaceObj = Array.isArray(cached) ? [] : {};
                Object.assign(latest, { [namespace]: namespaceObj });
            }

            (namespaceObj as Record<string, SettingValue>)[key] = value;
            const updated = deepmerge(cloneDeep(this.defaults), latest);
            this.persistence.write(latest);

            for (const setting of Object.keys(this.settings) as Array<keyof ISettingsFile>) {
                if (!Object.hasOwn(updated, setting)) delete this.settings[setting];
            }
            Object.assign(this.settings, updated);
        } catch (err) {
            Logger.getImperativeLogger().error("Unable to save settings");
            Logger.getImperativeLogger().error(err.toString());
            throw err;
        }
    }

    /**
     * Get a value of settings option
     * @param namespace {@link ISettingsFile}
     * @param key Name of a setting option to set
     */
    public get(namespace: keyof ISettingsFile, key: string): SettingValue {
        this.assertSafeSettingKey(`${namespace}.${key}`);
        const namespaceObj = this.settings[namespace];
        if (namespaceObj && typeof namespaceObj === "object") {
            return (namespaceObj as Record<string, SettingValue>)[key];
        }
        throw new ImperativeError({msg: `Namespace ${namespace} does not exist`});
    }

    /**
     * Get a member of ISettingsFile of specified namespace
     * @param namespace
     */
    public getNamespace<K extends keyof ISettingsFile>(namespace: K): ISettingsFile[K] {
        return this.settings[namespace];
    }

    /**
     * Get settings
     */
    public getSettings(): ISettingsFile {
        return this.settings;
    }

    private readLatestSettings(): ISettingsFile {
        let settings: ISettingsFile;
        try {
            settings = this.persistence.read();
        } catch (err) {
            if (err.code !== "ENOENT") throw err;
        }
        if (settings === undefined) return cloneDeep(this.settings);
        if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
            throw new ImperativeError({msg: "Settings must be a JSON object"});
        }
        return cloneDeep(settings);
    }

    private assertSafeSettingKey(key: string): void {
        if (ConfigUtils.hasUnsafeOrEmptyProperty(key)) {
            throw new ImperativeError({
                msg: `Invalid setting key '${key}': cannot use the reserved property names ` +
                    `${ConfigUtils.UNSAFE_PROP_NAMES.join(", ")}.`
            });
        }
    }
}
