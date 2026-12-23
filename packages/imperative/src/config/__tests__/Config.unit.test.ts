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
import * as findUp from "find-up";
import { ImperativeError } from "../../error/src/ImperativeError";
import { Config } from "../src/Config";
import { ConfigConstants } from "../src/ConfigConstants";
import * as JSONC from "comment-json";
import { ConfigLayers, ConfigSecure } from "../src/api";
import { ConfigSchema } from "../src/ConfigSchema";
import { TrustedConfigManager } from "../src/TrustedConfigManager";
import { EventOperator, EventProcessor } from "../../events";


const MY_APP = "my_app";


/**
 * Recursively generates the nested profile structure for a given level.
 * Uses "layerN" for profile names.
 *
 * @param currentDepth - The current nesting level (0-based).
 * @param maxDepth - The total number of nested profile layers required.
 * @returns The nested structure for the current level and its children,
 * formatted as { "layerN": { properties?, profiles: { ... } } }
 * or just {} for the level beyond maxDepth.
 */
const generateNestedLayer = (currentDepth: number, maxDepth: number): any => {
    // Base case: If we've reached the desired depth, the next 'profiles' object is empty.
    if (currentDepth >= maxDepth) {
        return {};
    }

    // Use the layerN naming convention
    const profileName = `layer${currentDepth}`;
    const layerData: any = {};

    // Add some sample properties to different layers to verify proper inheritance
    switch (currentDepth) {
        case 0:
            // Add "user" to first layer
            layerData.properties = { user: "testuser" };
            break;
        case 1:
            // Add "responseTimeout" to second layer
            layerData.properties = { responseTimeout: 30 };
            break;
        case 2:
            // Add "account" to third layer
            layerData.properties = { account: "IZUACCT" };
            break;
        case 5:
            // Add "socketConnectTimeout" to sixth layer
            layerData.properties = { socketConnectTimeout: 60 };
            break;
        default:
            break;
    }

    // Recursively generate the content for the next level's 'profiles' object
    const nextLevelProfiles = generateNestedLayer(currentDepth + 1, maxDepth);

    // Assign the generated nested structure to the 'profiles' key of the current layer
    layerData.profiles = nextLevelProfiles;

    // Final format: { "layer0": { properties: { ... }, profiles: { ... } } }
    return { [profileName]: layerData };
};

describe("Config tests", () => {
    beforeEach(() => {
        jest.spyOn(TrustedConfigManager, "isDirTrusted").mockResolvedValue(true);
        jest.spyOn(TrustedConfigManager, "isWorldWritable").mockReturnValue(false);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe("saving environment-managed credentials", () => {
        let tempDir: string;
        let homeDir: string;
        let originalEnv: NodeJS.ProcessEnv;

        beforeEach(() => {
            originalEnv = process.env;
            process.env = {
                ...originalEnv,
                CONFIG_SAVE_TEST_PORT: "443",
                CONFIG_SAVE_TEST_USER: "test-user"
            };
            // Config.load resolves projectDir with realpathSync.native, which expands Windows 8.3 short names (e.g. RUNNER~1)
            tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "zowe-config-env-")));
            homeDir = path.join(tempDir, "home");
            fs.mkdirSync(homeDir);
        });

        afterEach(() => {
            process.env = originalEnv;
            fs.rmSync(tempDir, { recursive: true, force: true });
        });

        it.each(["12345", "0", "true", "false", "null", '["secret"]', '{"nested":"secret"}'])(
            "should preserve references through save and reload for JSON credential %s",
            async (password) => {
                process.env.CONFIG_SAVE_TEST_PASSWORD = password;
                const configPath = path.join(tempDir, `${MY_APP}.config.json`);
                const properties = {
                    host: "example.test",
                    port: "$CONFIG_SAVE_TEST_PORT",
                    user: "${CONFIG_SAVE_TEST_USER}",
                    password: "$CONFIG_SAVE_TEST_PASSWORD"
                };
                fs.writeFileSync(configPath, JSON.stringify({
                    profiles: { test: { type: "zosmf", properties, secure: ["password"] } },
                    defaults: { zosmf: "test" }
                }));
                const store = new Map<string, string>();
                const vault = {
                    load: async (key: string) => store.get(key),
                    save: async (key: string, value: string) => { store.set(key, value); }
                };
                const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault });
                expect(config.properties.profiles.test.properties).toEqual({
                    host: "example.test", port: 443, user: "test-user", password: JSON.parse(password)
                });

                config.set("profiles.test.properties.host", "changed.test");
                await config.save();
                expect(JSON.parse(fs.readFileSync(configPath, "utf8")).profiles.test).toEqual({
                    type: "zosmf", properties: { ...properties, host: "changed.test" }, secure: ["password"]
                });
                expect(Array.from(store.entries())).toEqual([]);
                // Saving must not replace the resolved values in memory.
                expect(config.properties.profiles.test.properties).toEqual({
                    host: "changed.test", port: 443, user: "test-user", password: JSON.parse(password)
                });

                // A second save must also retain the references.
                await config.save();
                expect(JSON.parse(fs.readFileSync(configPath, "utf8")).profiles.test.properties).toEqual({
                    ...properties, host: "changed.test"
                });

                process.env.CONFIG_SAVE_TEST_PASSWORD = "67890";
                process.env.CONFIG_SAVE_TEST_PORT = "8443";
                await config.reload({ projectDir: tempDir, homeDir });
                expect(config.properties.profiles.test.properties).toEqual({
                    host: "changed.test", port: 8443, user: "test-user", password: 67890
                });
            }
        );

        it("should save the edited value when an edit is nested inside an environment-managed property", async () => {
            process.env.CONFIG_SAVE_TEST_SETTINGS = '{"timeout":30}';
            process.env.CONFIG_SAVE_TEST_PASSWORD = '{"nested":"secret"}';
            const configPath = path.join(tempDir, `${MY_APP}.config.json`);
            fs.writeFileSync(configPath, JSON.stringify({
                profiles: {
                    test: {
                        type: "zosmf",
                        properties: {
                            port: "$CONFIG_SAVE_TEST_PORT",
                            settings: "$CONFIG_SAVE_TEST_SETTINGS",
                            password: "$CONFIG_SAVE_TEST_PASSWORD"
                        },
                        secure: ["password"]
                    }
                },
                defaults: { zosmf: "test" }
            }));
            const store = new Map<string, string>();
            const vault = {
                load: async (key: string) => store.get(key),
                save: async (key: string, value: string) => { store.set(key, value); }
            };
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault });
            // Saving to the vault emits a Zowe event, which reads extenders.json from the real Zowe home
            jest.spyOn(EventOperator, "getZoweProcessor").mockReturnValue({ emitZoweEvent: jest.fn() } as unknown as EventProcessor);

            config.set("profiles.test.properties.settings.timeout", 60);
            config.set("profiles.test.properties.password.nested", "changed");
            await config.save();

            expect(JSON.parse(fs.readFileSync(configPath, "utf8")).profiles.test.properties).toEqual({
                port: "$CONFIG_SAVE_TEST_PORT", settings: { timeout: 60 }
            });
            expect(JSON.parse(store.get(ConfigConstants.SECURE_ACCT))).toEqual({
                [configPath]: { "profiles.test.properties.password": { nested: "changed" } }
            });

            await config.reload({ projectDir: tempDir, homeDir });
            expect(config.properties.profiles.test.properties).toEqual({
                port: 443, settings: { timeout: 60 }, password: { nested: "changed" }
            });
        });
    });

    describe("lockConfig option", () => {
        let tempDir: string;
        let homeDir: string;
        let configPath: string;
        let store: Map<string, string>;
        let vault: { load: (key: string) => Promise<string>; save: (key: string, value: string) => Promise<void> };
        const initialConfig = JSON.stringify({
            profiles: { test: { type: "zosmf", properties: { host: "example.test" }, secure: ["password"] } },
            defaults: { zosmf: "test" }
        }, null, 4);
        const lockError = "because config edits are not allowed by the 'lockConfig' setting";

        beforeEach(() => {
            // Config.load resolves projectDir with realpathSync.native, which expands Windows 8.3 short names (e.g. RUNNER~1)
            tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "zowe-config-lock-")));
            homeDir = path.join(tempDir, "home");
            fs.mkdirSync(homeDir);
            configPath = path.join(tempDir, `${MY_APP}.config.json`);
            fs.writeFileSync(configPath, initialConfig);
            store = new Map<string, string>();
            vault = {
                load: async (key: string) => store.get(key),
                save: async (key: string, value: string) => { store.set(key, value); }
            };
            // Saving to the vault emits a Zowe event, which reads extenders.json from the real Zowe home
            jest.spyOn(EventOperator, "getZoweProcessor").mockReturnValue({ emitZoweEvent: jest.fn() } as unknown as EventProcessor);
        });

        afterEach(() => {
            fs.rmSync(tempDir, { recursive: true, force: true });
        });

        it.each([
            ["is not specified", undefined, false],
            ["is false", false, false],
            ["is true", true, true]
        ])("should report the lock status when lockConfig %s", async (_desc, lockConfig, expected) => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, lockConfig });
            expect(config.isLocked()).toBe(expected);
        });

        it("should keep the lock status after reload", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, lockConfig: true });
            await config.reload({ projectDir: tempDir, homeDir });
            expect(config.isLocked()).toBe(true);
        });

        it("should save a secure value for a property that is already listed as secure", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.set("profiles.test.properties.password", "secret", { secure: true });
            await config.save();

            expect(fs.readFileSync(configPath, "utf8")).toEqual(initialConfig);
            expect(JSON.parse(store.get(ConfigConstants.SECURE_ACCT))).toEqual({
                [configPath]: { "profiles.test.properties.password": "secret" }
            });
        });

        it("should save a secure value when the config file has different formatting and comments", async () => {
            const commented = "// managed by admin\n" + JSON.stringify(JSON.parse(initialConfig));
            fs.writeFileSync(configPath, commented);
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.set("profiles.test.properties.password", "secret", { secure: true });
            await config.save();

            expect(fs.readFileSync(configPath, "utf8")).toEqual(commented);
            expect(store.has(ConfigConstants.SECURE_ACCT)).toBe(true);
        });

        it("should save all layers when only secure values changed and other layers do not exist", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.set("profiles.test.properties.password", "secret", { secure: true });
            await config.save(true);

            expect(fs.readdirSync(tempDir).sort()).toEqual(["home", `${MY_APP}.config.json`]);
            expect(fs.readdirSync(homeDir)).toEqual([]);
            expect(fs.readFileSync(configPath, "utf8")).toEqual(initialConfig);
        });

        it.each([
            ["a non-secure property is changed", (config: Config) => config.set("profiles.test.properties.host", "changed.test")],
            ["a new secure property is added", (config: Config) => config.set("profiles.test.properties.user", "admin", { secure: true })],
            ["a property is deleted", (config: Config) => config.delete("profiles.test.properties.host")]
        ])("should throw without updating the file or vault when %s", async (_desc, edit) => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.set("profiles.test.properties.password", "secret", { secure: true });
            edit(config);

            await expect(config.save()).rejects.toThrow(`Refusing to write "${configPath}" ${lockError}`);
            expect(fs.readFileSync(configPath, "utf8")).toEqual(initialConfig);
            expect(store.size).toBe(0);
        });

        it.each(["save", "write"])("should keep the original password when saving another layer after a rejected %s", async (operation) => {
            const password = "profiles.test.properties.password";
            const globalPath = path.join(homeDir, `${MY_APP}.config.json`);
            fs.writeFileSync(globalPath, initialConfig);
            store.set(ConfigConstants.SECURE_ACCT, JSON.stringify({ [configPath]: { [password]: "original" } }));
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.set(password, "rejected", { secure: true });
            config.set("profiles.test.properties.host", "changed.test");

            if (operation === "save") {
                await expect(config.save()).rejects.toThrow(lockError);
            } else {
                expect(() => config.api.layers.write()).toThrow(lockError);
            }

            config.api.layers.activate(false, true);
            config.set(password, "global", { secure: true });
            await config.save();
            expect(JSON.parse(store.get(ConfigConstants.SECURE_ACCT))).toEqual({
                [configPath]: { [password]: "original" },
                [globalPath]: { [password]: "global" }
            });
        });

        it("should throw without creating a file when initializing a new config", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, vault, lockConfig: true });
            config.api.layers.activate(false, true);
            config.api.layers.merge({ profiles: { base: { type: "base", properties: { host: "example.test" } } }, defaults: {} });

            const globalPath = path.join(homeDir, `${MY_APP}.config.json`);
            await expect(config.save()).rejects.toThrow(`Refusing to write "${globalPath}" ${lockError}`);
            expect(fs.existsSync(globalPath)).toBe(false);
        });

        it("should throw when writing a layer directly", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, lockConfig: true });
            config.api.layers.set({ profiles: {}, defaults: {} });

            expect(() => config.api.layers.write()).toThrow(`Refusing to write "${configPath}" ${lockError}`);
            expect(fs.readFileSync(configPath, "utf8")).toEqual(initialConfig);
        });

        it("should save property changes when lockConfig is false", async () => {
            const config = await Config.load(MY_APP, { projectDir: tempDir, homeDir, lockConfig: false });
            config.set("profiles.test.properties.host", "changed.test");
            await config.save();

            expect(JSON.parse(fs.readFileSync(configPath, "utf8")).profiles.test.properties.host).toBe("changed.test");
        });
    });

    describe("schema write containment", () => {
        let tempDir: string;
        let projectDir: string;
        let outsideDir: string;
        let config: Config;
        const schema = ConfigSchema.buildSchema([]);
        const fileLinkTest = process.platform === "win32" ? it.skip : it;

        beforeEach(async () => {
            tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "zowe-schema-"));
            projectDir = path.join(tempDir, "project");
            outsideDir = path.join(tempDir, "outside");
            fs.mkdirSync(projectDir);
            fs.mkdirSync(outsideDir);
            jest.spyOn(TrustedConfigManager, "list").mockReturnValue([projectDir]);
            config = await Config.load(MY_APP, { projectDir, homeDir: outsideDir, noLoad: true });
            config.layerActive().properties.$schema = "./zowe.schema.json";
        });

        afterEach(() => {
            fs.rmSync(tempDir, { recursive: true, force: true });
        });

        const updateSchema = () => ConfigSchema["_updateSchemaActive"]({
            config, layer: config.layerActive(), updatedPaths: {}, updateOptions: { schema }
        }, true, false)[config.layerActive().path].updated;

        it("creates and updates a regular schema within the layer directory", () => {
            const schemaPath = path.join(projectDir, "zowe.schema.json");
            expect(updateSchema()).toBe(true);
            expect(JSON.parse(fs.readFileSync(schemaPath, "utf8"))).toEqual(schema);
            fs.writeFileSync(schemaPath, "{}");
            config.setSchema(schema);
            expect(JSON.parse(fs.readFileSync(schemaPath, "utf8"))).toEqual(schema);
        });

        it.each([false, true])("rejects an escaped directory link with existing target: %s", (exists) => {
            const target = path.join(outsideDir, "zowe.schema.json");
            if (exists) fs.writeFileSync(target, "victim configuration");
            fs.symlinkSync(outsideDir, path.join(projectDir, "linked"), process.platform === "win32" ? "junction" : "dir");
            config.layerActive().properties.$schema = "./linked/zowe.schema.json";

            expect(updateSchema()).toBe(false);
            if (exists) {
                expect(fs.readFileSync(target, "utf8")).toBe("victim configuration");
            } else {
                expect(fs.existsSync(target)).toBe(false);
            }
        });

        fileLinkTest.each(["outside", "inside", "dangling"])("refuses a %s destination file symlink", (location) => {
            const target = path.join(location === "inside" ? projectDir : outsideDir, "victim.json");
            if (location !== "dangling") fs.writeFileSync(target, "victim configuration");
            fs.symlinkSync(path.relative(projectDir, target), path.join(projectDir, "zowe.schema.json"));

            expect(updateSchema()).toBe(false);
            if (location !== "dangling") {
                expect(fs.readFileSync(target, "utf8")).toBe("victim configuration");
            } else {
                expect(fs.existsSync(target)).toBe(false);
            }
        });
    });

    describe("load", () => {
        beforeEach(() => {
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        });

        it("should load project user config", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.user.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(true)      // Project user layer
                .mockReturnValueOnce(false)     // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = await Config.load(MY_APP);
            expect(config.properties).toMatchSnapshot();
        });

        it("should load project config", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = await Config.load(MY_APP);
            expect(config.properties).toMatchSnapshot();
        });

        it("should form the full path to the config file", async () => {
            const actualConfigPathNm = __dirname + "/__resources__/project.config.json";
            jest.spyOn(Config, "search").mockReturnValue(actualConfigPathNm);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = await Config.load(MY_APP);
            const formedConfigPathNm = config.formMainConfigPathNm({ addPath: true });
            expect(formedConfigPathNm).toBe(actualConfigPathNm);
        });

        it("should form the just the config file name", async () => {
            const actualConfigFileNm = MY_APP + ".config.json";
            const actualConfigPathNm = __dirname + "/__resources__/" + actualConfigFileNm;
            jest.spyOn(Config, "search").mockReturnValue(actualConfigPathNm);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = await Config.load(MY_APP);
            const formedConfigFileNm = config.formMainConfigPathNm({ addPath: false });
            expect(formedConfigFileNm).toBe(actualConfigFileNm);
        });

        it("should form the just the config file name when no config exists", async () => {
            const actualConfigFileNm = MY_APP + ".config.json";
            const actualConfigPathNm = __dirname + "/__resources__/" + actualConfigFileNm;
            jest.spyOn(Config, "search").mockReturnValue(actualConfigPathNm);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = new (Config as any)();
            config.mApp = MY_APP;
            config.mLayers = [{ exists: false }];

            const formedConfigFileNm = config.formMainConfigPathNm({ addPath: true });
            expect(formedConfigFileNm).toBe(actualConfigFileNm);
        });

        it("should load user config", async () => {
            jest.spyOn(Config, "search").mockReturnValue(null);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(false)     // Project layer
                .mockReturnValueOnce(true)      // User layer
                .mockReturnValueOnce(false);    // Global layer
            const config = await Config.load(MY_APP, { homeDir: __dirname + "/__resources__" });
            expect(config.properties).toMatchSnapshot();
        });

        it("should load global config", async () => {
            jest.spyOn(Config, "search").mockReturnValue(null);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(false)     // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(true);     // Global layer
            const config = await Config.load(MY_APP, { homeDir: __dirname + "/__resources__" });
            expect(config.properties).toMatchSnapshot();
        });

        it("should merge multiple config files", async () => {
            jest.spyOn(Config, "search")
                .mockReturnValueOnce(__dirname + "/__resources__/project.config.user.json")
                .mockReturnValueOnce(__dirname + "/__resources__/project.config.json");
            jest.spyOn(fs, "existsSync").mockReturnValue(true);
            const config = await Config.load(MY_APP, { homeDir: __dirname + "/__resources__" });
            expect(config.properties).toMatchSnapshot();
        });

        it("should not load project config files when projectDir is false", async () => {
            jest.spyOn(Config, "search")
                .mockReturnValueOnce(__dirname + "/__resources__/project.config.user.json")
                .mockReturnValueOnce(__dirname + "/__resources__/project.config.json");
            jest.spyOn(fs, "existsSync").mockReturnValue(false);
            const config = await Config.load(MY_APP, { projectDir: false });
            expect(config.layers[0].path).toBe("");
            expect(config.layers[1].path).toBe("");
            expect(config.layers[2].path).toContain(config.mHomeDir);
            expect(config.layers[3].path).toContain(config.mHomeDir);
        });

        it("should load a config and populate missing defaults", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            jest.spyOn(fs, "readFileSync").mockReturnValueOnce("{}");
            const config = await Config.load(MY_APP);
            expect(config.properties).toMatchSnapshot();
            expect(config.properties.defaults).toEqual({});
            expect(config.properties.profiles).toEqual({});
        });

        it("should load a config that contains environment variables", async () => {
            const oldProcessValue = process.env["TESTCOLOR"];
            jest.spyOn(Config, "search").mockReturnValue(null);
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(false)     // Project layer
                .mockReturnValueOnce(true)      // User layer
                .mockReturnValueOnce(false);    // Global layer
            process.env["TESTCOLOR"] = "burgandy";
            let config: Config | undefined;
            try {
                config = await Config.load(MY_APP, { homeDir: __dirname + "/__resources__/ProfInfoApp_environment_variables" });
            } catch (err) {
                // Do nothing
            } finally {
                process.env["TESTCOLOR"] = oldProcessValue;
                expect(config?.properties).toMatchSnapshot();
                expect(config?.properties.profiles.fruit.profiles.apple.properties.color).toEqual("burgandy");
                expect(config?.mEnvVarManaged).toEqual([{
                    user: true,
                    global: true,
                    propPath: "profiles.fruit.profiles.apple.properties.color",
                    replacementValue: "burgandy",
                    originalValue: "$TESTCOLOR"
                }]);
                expect(config?.envVarManaged).toEqual([{
                    user: true,
                    global: true,
                    propPath: "profiles.fruit.profiles.apple.properties.color",
                    replacementValue: "burgandy",
                    originalValue: "$TESTCOLOR"
                }]);
            }
        });

        it("should fail to load config that is not JSON", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            jest.spyOn(fs, "readFileSync").mockReturnValueOnce("This is not JSON");
            let error: any;
            try {
                await Config.load(MY_APP);
            } catch (err) {
                error = err;
            }
            expect(error).toBeDefined();
            expect(error.message).toContain("Error parsing JSON in the file");
            expect(error.message).toContain(__dirname + "/__resources__");
            expect(error.message).toContain("Line 1, Column 0");
            expect(error instanceof ImperativeError).toBe(true);
            expect(error.suppressDump).toBe(true);
        });

        it("should fail to load config that seems to exist but doesn't", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/fakeproject.config.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            jest.spyOn(fs, "readFileSync");
            let error: any;
            try {
                await Config.load(MY_APP);
            } catch (err) {
                error = err;
            }
            expect(error).toBeDefined();
            expect(error.message).toContain("An error was encountered while trying to read the file");
            expect(error.message).toContain(__dirname + "/__resources__");
            expect(error instanceof ImperativeError).toBe(true);
        });

        it("should not actually load config that seems to exist but is malformed when noLoad specified", async () => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/badproject.config.json");
            jest.spyOn(fs, "existsSync")
                .mockReturnValueOnce(false)     // Project user layer
                .mockReturnValueOnce(true)      // Project layer
                .mockReturnValueOnce(false)     // User layer
                .mockReturnValueOnce(false);    // Global layer
            jest.spyOn(fs, "readFileSync");
            let readError: any;
            const config = await Config.load(MY_APP, {noLoad: true});
            try {
                for (const layer of config.mLayers) { config.api.layers.read(layer); }
            } catch (err) {
                readError = err;
            }
            expect(readError).toBeDefined();
            expect(config.properties).toMatchSnapshot();
        });

        it.each([3, 4, 10, 100])("should merge properties from a deeply nested configuration with %i layers", async (numLayers) => {
            const nestedConfig: any = {
                profiles: generateNestedLayer(0, numLayers),
                defaults: {}
            };

            jest.spyOn(Config, "search").mockReturnValue("/fake/path/to/nested.config.json");
            jest.spyOn(fs, "existsSync").mockReturnValue(true);
            jest.spyOn(fs, "readFileSync").mockReturnValue(JSON.stringify(nestedConfig));

            const config = await Config.load(MY_APP);

            for (let i = 0; i < numLayers; i++) {
                const profilePath = i === 0 ?
                    "layer0" : Array.from({ length: i }).map((v, i) => (i + 1).toString()).reduce((all, cur) => all + `.layer${cur}`, "layer0");
                const profile = config.api.profiles.get(profilePath, true);
                if (!profile) {
                    throw new Error(`Could not navigate to profile at depth ${i + 1}`);
                }
                expect(profile["user"]).toBe("testuser");
                if (i === 0) {
                    // responseTimeout is only on profiles within layer1
                    expect(profile["responseTimeout"]).toBeUndefined();
                    continue;
                }
                expect(profile["responseTimeout"]).toBe(30);
                if (i === 1) {
                    // account is only on profiles within layer2
                    expect(profile["account"]).toBeUndefined();
                    continue;
                }
                expect(profile["account"]).toBe("IZUACCT");
                if (i < 5) {
                    // first 5 layers do not have socketConnectTimeout
                    expect(profile["socketConnectTimeout"]).toBeUndefined();
                    continue;
                }
                expect(profile["socketConnectTimeout"]).toBe(60);
            }
        });
    });

    it("should reload config in new project directory", async () => {
        // First load project and project user layers
        jest.spyOn(Config, "search")
            .mockReturnValueOnce(__dirname + "/__resources__/project.config.user.json")
            .mockReturnValueOnce(__dirname + "/__resources__/project.config.json");
        jest.spyOn(fs, "existsSync")
            .mockReturnValueOnce(true)      // Project user layer
            .mockReturnValueOnce(true)      // Project layer
            .mockReturnValueOnce(false)     // User layer
            .mockReturnValueOnce(false);    // Global layer
        const homedirSpy = jest.spyOn(os, "homedir");
        const config = await Config.load(MY_APP);
        expect(config.properties.profiles.fruit.profiles.orange).toBeDefined();
        expect(config.properties.profiles.vegetable).toBeUndefined();

        // Then reload the layers with different contents
        jest.spyOn(Config, "search")
            .mockReturnValueOnce(__dirname + "/__resources__/my_app.config.user.json")
            .mockReturnValueOnce(__dirname + "/__resources__/my_app.config.json");
        jest.spyOn(fs, "existsSync")
            .mockReturnValueOnce(true)      // Project user layer
            .mockReturnValueOnce(true)      // Project layer
            .mockReturnValueOnce(false)     // User layer
            .mockReturnValueOnce(false);    // Global layer
        const layerReadSpy = jest.spyOn(ConfigLayers.prototype, "read");
        const secureLoadSpy = jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        jest.spyOn(ConfigSecure.prototype, "loadFailed", "get").mockReturnValue(true);
        await config.reload();
        expect(config.properties.profiles.fruit.profiles.banana).toBeDefined();
        expect(config.properties.profiles.vegetable).toBeDefined();
        expect(homedirSpy).toHaveBeenCalledTimes(1);
        expect(layerReadSpy).toHaveBeenCalledTimes(4);
        expect(secureLoadSpy).not.toHaveBeenCalled();
    });

    it("should reload config in new project directory with secure credentials", async () => {
        // First load project and project user layers
        jest.spyOn(Config, "search")
            .mockReturnValueOnce(__dirname + "/__resources__/project.config.user.json")
            .mockReturnValueOnce(__dirname + "/__resources__/project.config.json");
        jest.spyOn(fs, "existsSync")
            .mockReturnValueOnce(true)      // Project user layer
            .mockReturnValueOnce(true)      // Project layer
            .mockReturnValueOnce(false)     // User layer
            .mockReturnValueOnce(false);    // Global layer
        const homedirSpy = jest.spyOn(os, "homedir");
        const config = await Config.load(MY_APP);
        expect(config.properties.profiles.fruit.profiles.orange).toBeDefined();
        expect(config.properties.profiles.vegetable).toBeUndefined();

        // Then reload the layers with different contents
        jest.spyOn(Config, "search")
            .mockReturnValueOnce(__dirname + "/__resources__/my_app.config.user.json")
            .mockReturnValueOnce(__dirname + "/__resources__/my_app.config.json");
        jest.spyOn(fs, "existsSync")
            .mockReturnValueOnce(true)      // Project user layer
            .mockReturnValueOnce(true)      // Project layer
            .mockReturnValueOnce(false)     // User layer
            .mockReturnValueOnce(false);    // Global layer
        const layerReadSpy = jest.spyOn(ConfigLayers.prototype, "read");
        const secureLoadSpy = jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        jest.spyOn(ConfigSecure.prototype, "loadFailed", "get").mockReturnValue(false);
        await config.reload();
        expect(config.properties.profiles.fruit.profiles.banana).toBeDefined();
        expect(config.properties.profiles.vegetable).toBeDefined();
        expect(homedirSpy).toHaveBeenCalledTimes(1);
        expect(layerReadSpy).toHaveBeenCalledTimes(4);
        expect(secureLoadSpy).toHaveBeenCalledTimes(1);
    });

    it("should return the app name", () => {
        const config = new (Config as any)();
        config.mApp = "greatAppName";
        expect(config.appName).toBe("greatAppName");
    });

    it("should find config that exists if any layers exist", () => {
        const config = new (Config as any)();
        config.mLayers = [
            { exists: false },
            { exists: true },
            { exists: false }
        ];
        expect(config.exists).toBe(true);
    });

    it("should not find config that exists if no layers exist", () => {
        const config = new (Config as any)();
        config.mLayers = [{ exists: false }];
        expect(config.exists).toBe(false);
    });

    it("should provide a deep copy of layers", () => {
        const config = new (Config as any)();
        config.mLayers = [];
        config.layers.push({});
        expect(Object.keys(config.mLayers).length).toBe(0);
    });

    it("should mask secure values in maskedProperties", async () => {
        jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.json");
        jest.spyOn(fs, "existsSync")
            .mockReturnValueOnce(false)     // Project user layer
            .mockReturnValueOnce(true)      // Project layer
            .mockReturnValueOnce(false)     // User layer
            .mockReturnValueOnce(false);    // Global layer
        const config = await Config.load(MY_APP);
        expect(config.properties.profiles.fruit.properties.secret).toBeUndefined();
        expect(config.maskedProperties.profiles.fruit.properties.secret).toBeUndefined();
        config.layerActive().properties.profiles.fruit.properties.secret = "area51";
        expect(config.maskedProperties.profiles.fruit.properties.secret).toBe(ConfigConstants.SECURE_VALUE);
    });

    describe("set", () => {
        beforeEach(() => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.user.json");
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true).mockReturnValue(false);
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        });

        it("should set boolean true in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "true", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe(true);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "true");
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe("true");
        });

        it("should set boolean false in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "false", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe(false);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "false");
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe("false");
        });

        it("should set integer value in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.price", "2", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.price).toBe(2);
            config.set("profiles.fruit.profiles.apple.properties.price", "2");
            expect(config.properties.profiles.fruit.profiles.apple.properties.price).toBe("2");
        });

        it("should append to array value in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.properties.tags", []);
            config.set("profiles.fruit.properties.tags", "sweet", { parseString: true });
            expect(config.properties.profiles.fruit.properties.tags.length).toBe(1);
            expect(config.properties.profiles.fruit.properties.tags[0]).toBe("sweet");
            config.set("profiles.fruit.properties.tags", "sweet");
            expect(config.properties.profiles.fruit.properties.tags).toBe("sweet");
        });

        it("should set secure string value in config", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.set("profiles.fruit.profiles.apple.properties.secret", "@ppl3", { secure: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.secret).toBe("@ppl3");
            expect(layer.properties.profiles.fruit.profiles.apple.secure.length).toBe(1);
            expect(layer.properties.profiles.fruit.profiles.apple.secure[0]).toBe("secret");
        });

        it("should fail to set a value in the config if it is managed by environment variables", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.set("profiles.fruit.profiles.apple.properties.secret", "@ppl3", { secure: true });
            config.mEnvVarManaged.push({
                global: layer.global,
                user: layer.user,
                propPath: "profiles.fruit.profiles.apple.properties.secret",
                originalValue: "$FAKE",
                replacementValue: "@ppl3"
            });
            let error;
            try {
                config.set("profiles.fruit.profiles.apple.properties.secret", "@ppl4", { secure: true });
            } catch (err) {
                error = err;
            }

            expect(error).toBeDefined();
            expect(error).toBeInstanceOf(ImperativeError);
            expect(error.message).toContain("managed by environment variables");
            expect(config.properties.profiles.fruit.profiles.apple.properties.secret).toEqual("@ppl3");
            expect(layer.properties.profiles.fruit.profiles.apple.secure.length).toEqual(1);
        });

        it("should set schema URI at top of config", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.setSchema("./schema.json");
            const jsonText = JSON.stringify(layer.properties);
            expect(jsonText.match(/^{\s*"\$schema":/)).not.toBeNull();
        });

        it("should save schema to disk if object is provided", async () => {
            const writeFileSpy = jest.spyOn(fs, "writeFileSync").mockReturnValueOnce(undefined);
            const config = await Config.load(MY_APP);
            config.setSchema({ $schema: "./schema.json" });
            expect(writeFileSpy).toHaveBeenCalledTimes(1);
            const jsonText = writeFileSpy.mock.calls[0][1] as string;
            expect(jsonText).toBeDefined();
            expect(jsonText.match(/^{\s*"\$schema":/)).not.toBeNull();
        });

        it("should not save schema to disk if $schema escapes the config directory via traversal", async () => {
            const writeFileSpy = jest.spyOn(fs, "writeFileSync").mockImplementation(() => undefined);
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            layer.properties.$schema = "./../../../../../../../../evil.schema.json";
            config.setSchema({ title: "malicious" });
            expect(writeFileSpy).not.toHaveBeenCalled();
            writeFileSpy.mockRestore();
        });

        it("should not save schema to disk if $schema is an absolute path outside the config directory", async () => {
            const writeFileSpy = jest.spyOn(fs, "writeFileSync").mockImplementation(() => undefined);
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            layer.properties.$schema = path.resolve(path.sep, "evil.schema.json");
            config.setSchema({ title: "malicious" });
            expect(writeFileSpy).not.toHaveBeenCalled();
            writeFileSpy.mockRestore();
        });

        it("should add a new layer when one is specified in the set", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.mango.properties.color", "orange");
            expect(config.properties.profiles.fruit.profiles.mango.properties.color).toBe("orange");
            expect(config.properties.profiles).toMatchSnapshot();
        });

        it("should fail to secure a profile object in config", async () => {
            const config = await Config.load(MY_APP);
            let caughtError;

            try {
                config.set("profiles.fruit.profiles.apple", {
                    properties: {
                        secret: "@ppl3"
                    }
                }, { secure: true });
            } catch (error) {
                caughtError = error;
            }

            expect(caughtError).toBeDefined();
            expect(caughtError.message).toBe("The secure option is only valid when setting a single property");
        });

        describe("prototype pollution", () => {
            // Regression test for the auto-store prototype-pollution vector: a
            // malicious project config could resolve a profile name to
            // "__proto__", causing the auto-store path to call
            // config.set("profiles.__proto__.properties.<prop>", value) and
            // walk onto Object.prototype.
            afterEach(() => {
                // Ensure a leaked pollution in one assertion can't mask another
                delete (Object.prototype as any).properties;
            });

            it.each([
                "profiles.__proto__.properties.host",
                "profiles.constructor.properties.host",
                "profiles.prototype.properties.host",
                "__proto__.polluted"
            ])("should reject the reserved path segment in '%s'", async (badPath) => {
                const config = await Config.load(MY_APP);
                let caughtError: Error;
                try {
                    config.set(badPath, "attacker-value");
                } catch (error) {
                    caughtError = error;
                }
                expect(caughtError).toBeDefined();
                expect(caughtError.message).toContain("reserved property names");
                // The core guarantee: Object.prototype was NOT polluted
                expect(Object.getOwnPropertyNames(Object.prototype)).not.toContain("properties");
                expect(Object.getOwnPropertyNames(Object.prototype)).not.toContain("polluted");
                expect(({} as any).properties).toBeUndefined();
            });

            it("should not pollute the prototype and should not create the malicious profile", async () => {
                const config = await Config.load(MY_APP);
                expect(() => config.set("profiles.__proto__.properties.host", "evil")).toThrow();
                // A freshly created, unrelated object must not inherit anything
                expect(({} as any).properties).toBeUndefined();
                // Nothing was written into the active layer either
                const layer = (config as any).layerActive();
                expect(Object.getOwnPropertyNames(layer.properties.profiles)).not.toContain("__proto__");
            });

            it("should still set a legitimate property whose profile is literally named 'profiles'", async () => {
                const config = await Config.load(MY_APP);
                // "profiles" is a legal (if unusual) profile name and must not be blocked
                config.set("profiles.profiles.properties.color", "green");
                expect(config.properties.profiles.profiles.properties.color).toBe("green");
            });

            it.each([
                "",
                ".profiles.lpar1.properties.host",
                "profiles.lpar1.properties.host.",
                "profiles..properties.host"
            ])("should reject the empty path segment in '%s'", async (badPath) => {
                const config = await Config.load(MY_APP);
                let caughtError: Error;
                try {
                    config.set(badPath, "some-value");
                } catch (error) {
                    caughtError = error;
                }
                expect(caughtError).toBeDefined();
                expect(caughtError.message).toContain("may not be empty");
            });
        });
    });

    describe("set (with comments)", () => {
        const blockComment = "/* block-comment */";
        const lineComment = "// line-comment";
        beforeEach(() => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/commented-project.config.user.json");
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true).mockReturnValue(false);
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        });

        it("should set boolean true in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "true", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe(true);

            const layer = (config as any).layerActive();
            const testObj = JSONC.stringify(layer.properties.profiles.fruit.profiles.apple.properties, null, ConfigConstants.INDENT)
                .split("\n").find((item) => item.indexOf("ripe") >= 0);
            expect(testObj).toContain(blockComment);
            expect(testObj).toContain(lineComment);
        });

        it("should set boolean false in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.ripe", "false", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.ripe).toBe(false);

            const layer = (config as any).layerActive();
            const testObj = JSONC.stringify(layer.properties.profiles.fruit.profiles.apple.properties, null, ConfigConstants.INDENT)
                .split("\n").find((item) => item.indexOf("ripe") >= 0);
            expect(testObj).toContain(blockComment);
            expect(testObj).toContain(lineComment);
        });

        it("should set integer value in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.profiles.apple.properties.price", "2", { parseString: true });
            expect(config.properties.profiles.fruit.profiles.apple.properties.price).toBe(2);

            const layer = (config as any).layerActive();
            const testObj = JSONC.stringify(layer.properties.profiles.fruit.profiles.apple.properties, null, ConfigConstants.INDENT)
                .split("\n").find((item) => item.indexOf("price") >= 0);
            expect(testObj).toContain(blockComment);
            expect(testObj).toContain(lineComment);
        });

        it("should append to array value in config", async () => {
            const config = await Config.load(MY_APP);
            config.set("profiles.fruit.properties.tags", "sweet", { parseString: true });
            expect(config.properties.profiles.fruit.properties.tags.length).toBe(1);
            expect(config.properties.profiles.fruit.properties.tags[0]).toBe("sweet");

            const layer = (config as any).layerActive();
            expect(JSONC.stringify(layer.properties.profiles.fruit.properties.tags, null, ConfigConstants.INDENT)).toContain(blockComment);
            expect(JSONC.stringify(layer.properties.profiles.fruit.properties.tags, null, ConfigConstants.INDENT)).toContain(lineComment);
        });

        it("should set secure string value in config", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            layer.path = path.basename(layer.path); // Everyone has a different path.

            config.set("profiles.fruit.profiles.apple.properties.secret", "@ppl3", { secure: true });

            expect(config.properties.profiles.fruit.profiles.apple.properties.secret).toBe("@ppl3");
            expect(layer.properties.profiles.fruit.profiles.apple.secure.length).toBe(1);
            expect(layer.properties.profiles.fruit.profiles.apple.secure[0]).toBe("secret");

            expect(JSONC.stringify(layer.properties.profiles.fruit.secure, null, ConfigConstants.INDENT)).toContain(blockComment);
            expect(JSONC.stringify(layer.properties.profiles.fruit.secure, null, ConfigConstants.INDENT)).toContain(lineComment);
        });

        // NOTE: config.setSchema remove comments from the $schema property
        it("should set schema URI at top of config", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.setSchema("./schema.json");
            const jsonText = JSONC.stringify(layer.properties);
            expect(jsonText.match(/^{\s*"\$schema":/)).not.toBeNull();

            const testObj = JSONC.stringify(layer.properties, null, ConfigConstants.INDENT).split("\n").find((item) => item.indexOf("$schema") >= 0);
            expect(testObj).not.toContain(blockComment);
            expect(testObj).not.toContain(lineComment);
        });
    });

    describe("delete", () => {
        beforeEach(() => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.user.json");
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true).mockReturnValue(false);
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        });

        it("should remove secure property from profile and secure array", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.set("profiles.fruit.properties.secret", "area51", { secure: true });
            expect(config.properties.profiles.fruit.properties.secret).toBe("area51");
            expect(layer.properties.profiles.fruit.secure).toContain("secret");
            config.delete("profiles.fruit.properties.secret");
            expect(config.properties.profiles.fruit.properties.secret).toBeUndefined();
            expect(layer.properties.profiles.fruit.secure).not.toContain("secret");
        });

        it("should remove insecure property from profile only", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.set("profiles.fruit.properties.secret", "area51", { secure: true });
            expect(config.properties.profiles.fruit.properties.secret).toBe("area51");
            expect(layer.properties.profiles.fruit.secure).toContain("secret");
            config.delete("profiles.fruit.properties.secret", { secure: false });
            expect(config.properties.profiles.fruit.properties.secret).toBeUndefined();
            expect(layer.properties.profiles.fruit.secure).toContain("secret");
        });

        it("should remove profile from config and all its properties from secure array", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.set("profiles.fruit.properties.secret", "area51", { secure: true });
            expect(config.properties.profiles.fruit.properties.secret).toBe("area51");
            expect(layer.properties.profiles.fruit.secure).toContain("secret");
            config.delete("profiles.fruit");
            expect(config.properties.profiles.fruit).toBeUndefined();
            expect(layer.properties.profiles.fruit).toBeUndefined();
        });

        it("should remove profile from config without properties in secure array", async () => {
            const config = await Config.load(MY_APP);
            const layer = (config as any).layerActive();
            config.delete("profiles.fruit");
            expect(config.properties.profiles.fruit).toBeUndefined();
            expect(layer.properties.profiles.fruit).toBeUndefined();
        });
    });

    describe("paths", () => {
        beforeEach(() => {
            jest.spyOn(Config, "search").mockReturnValue(__dirname + "/__resources__/project.config.user.json");
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true).mockReturnValue(false);
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);
        });
        it("should get paths", async () => {
            const config = await Config.load(MY_APP);
            const paths: string[] = config.paths;
            const expectedPath: string = __dirname + "/__resources__/project.config.user.json";
            expect(paths).toContain(expectedPath);
        });
    });

    describe("search", () => {
        const configFile = "project.config.user.json";
        const configDir = path.join(__dirname, "__resources__");
        it("should search for a file in the same directory", async () => {
            const expectedPath = path.join(configDir, configFile);
            const file = Config.search(configFile, { startDir: configDir });
            expect(file).toBe(expectedPath);
        });
        it("should search for a file in the parent directory", async () => {
            const expectedPath = path.join(configDir, "..", configFile);
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false).mockReturnValue(true);
            const file = Config.search(configFile, { startDir: configDir });
            expect(file).toBe(path.resolve(expectedPath));
        });
        it("should search for and not return file in the parent directory because the parent directory is the global directory", async () => {
            const notExpectedPath = path.join(configDir, "..", configFile);
            const expectedPath = path.join(configDir, "..", "..", configFile);
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false).mockReturnValue(true);
            const file = Config.search(configFile, { ignoreDirs: [path.join(configDir, "..")], startDir: configDir });
            expect(file).not.toBe(notExpectedPath);
            expect(file).toBe(path.resolve(expectedPath));
        });
        it("should fail to find a file", async () => {
            const existsSpy = jest.spyOn(fs, "existsSync").mockReturnValue(false);
            const file = Config.search(configFile, { startDir: configDir });
            expect(file).toBeNull();
            expect(existsSpy).toHaveBeenCalledTimes(configDir.split(path.sep).length);
        });

        describe("without opts", () => {
            beforeEach(() => {
                const oldFindUp = findUp.sync;
                jest.spyOn(findUp, "sync").mockImplementationOnce((matcher, options) => oldFindUp(matcher, { ...options, cwd: configDir }));
            });
            it("should search for and find a file", async () => {
                const expectedPath = path.join(configDir, configFile);
                jest.spyOn(fs, "existsSync").mockReturnValue(true);
                const file = Config.search(configFile);
                expect(file).toBe(expectedPath);
            });
            it("should search for and fail to find a file", async () => {
                jest.spyOn(fs, "existsSync").mockReturnValue(false);
                const file = Config.search(configFile);
                expect(file).toBeNull();
            });
        });
    });

    describe("getSchemaInfo", () => {
        let spyOnFsWriteFileSync: jest.SpyInstance;
        beforeEach(() => {
            spyOnFsWriteFileSync = jest.spyOn(fs, "writeFileSync");
        });

        it("should not be able to get any information if the $schema property is missing from the active layer", async () => {
            const config = await Config.load(MY_APP);
            config.layerActive().properties.$schema = null;
            expect(config.getSchemaInfo()).toEqual({
                local: false,
                original: null,
                resolved: null,
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: Local Path", async () => {
            const config = await Config.load(MY_APP);
            const localPath = `./packages/imperative/src/config/__tests__/__resources__/${MY_APP}.schema.json`;
            const schemaPath = path.join(__dirname, "__resources__", `${MY_APP}.schema.json`);
            config.setSchema(localPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: localPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: Absolute Path", async () => {
            const config = await Config.load(MY_APP);
            const schemaPath = path.join(__dirname, "__resources__", `${MY_APP}.schema.json`);
            config.setSchema(schemaPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: schemaPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: File URL", async () => {
            const config = await Config.load(MY_APP);
            const schemaPath = path.join(__dirname, "__resources__", `${MY_APP}.schema.json`);
            config.setSchema("file://" + schemaPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: "file://" + schemaPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: Local Path not found", async () => {
            const config = await Config.load(MY_APP);
            const localPath = `./packages/imperative/src/config/__tests__/__resources__/FAKE.${MY_APP}.schema.json`;
            const schemaPath = path.join(__dirname, "__resources__", `FAKE.${MY_APP}.schema.json`);
            config.setSchema(localPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: localPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: Absolute Path not found", async () => {
            const config = await Config.load(MY_APP);
            const schemaPath = path.join(__dirname, "__resources__", `FAKE.${MY_APP}.schema.json`);
            config.setSchema(schemaPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: schemaPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: File URL not found", async () => {
            const config = await Config.load(MY_APP);
            const schemaPath = path.join(__dirname, "__resources__", `FAKE.${MY_APP}.schema.json`);
            config.setSchema("file://" + schemaPath);
            expect(config.getSchemaInfo()).toEqual({
                local: true,
                original: "file://" + schemaPath,
                resolved: schemaPath
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });

        it("should provide information based on the $schema property: Regular URL", async () => {
            const config = await Config.load(MY_APP);
            const schemaPath = `http://localhost/${MY_APP}.schema.json`;
            config.setSchema(schemaPath);
            expect(config.getSchemaInfo()).toEqual({
                local: false,
                original: schemaPath,
                resolved: schemaPath,
            });
            expect(spyOnFsWriteFileSync).not.toHaveBeenCalled();
        });
    });

    describe("reload path normalization", () => {
        it("should normalize projectDir using realpathSync.native on Windows", async () => {
            Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

            const rawPath = "C:/users/test/../project";
            const normalizedPath = "C:\\users\\project";
            const realPathSpy = jest.spyOn(fs.realpathSync, "native").mockReturnValue(normalizedPath as any);

            const config = new (Config as any)();
            config.mApp = MY_APP;
            config.mLayers = [];

            jest.spyOn(ConfigLayers.prototype, "read").mockImplementation(() => {});
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);

            await config.reload({ projectDir: rawPath });

            expect(realPathSpy).toHaveBeenCalledWith(rawPath);
            expect(config.mProjectDir).toBe(normalizedPath);

            Object.defineProperty(process, 'platform', { value: os.platform(), configurable: true });
        });

        it("should NOT normalize projectDir if not on Windows", async () => {
            Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
            const testPath = "/home/user/project";
            const realPathSpy = jest.spyOn(fs.realpathSync, "native");
            const config = new (Config as any)();
            config.mApp = MY_APP;
            jest.spyOn(ConfigLayers.prototype, "read").mockImplementation(() => {});
            jest.spyOn(ConfigSecure.prototype, "load").mockResolvedValue(undefined);

            await config.reload({ projectDir: testPath });

            expect(realPathSpy).not.toHaveBeenCalled();
            expect(config.mProjectDir).toBe(testPath);

            Object.defineProperty(process, 'platform', { value: os.platform(), configurable: true });
        });
    });
});
