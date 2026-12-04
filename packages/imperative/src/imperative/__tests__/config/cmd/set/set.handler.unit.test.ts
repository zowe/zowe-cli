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

import { IHandlerParameters } from "../../../../../cmd";
import { Config } from "../../../../../config/src/Config";
import { IConfigOpts } from "../../../../../config";
import { ImperativeConfig } from "../../../../../utilities";
import { IImperativeConfig } from "../../../../src/doc/IImperativeConfig";
import { ICredentialManagerInit } from "../../../../../security/src/doc/ICredentialManagerInit";
import { CredentialManagerFactory } from "../../../../../security";
import { expectedGlobalConfigObject, expectedGlobalUserConfigObject, expectedProjectConfigObject, expectedProjectUserConfigObject } from
    "../../../../../../__tests__/__integration__/imperative/__tests__/__integration__/cli/config/__resources__/expectedObjects";
import SetHandler from "../../../../src/config/cmd/set/set.handler";
import * as config from "../../../../../../__tests__/__integration__/imperative/src/imperative";
import { keyring as keytar } from "@zowe/secrets-for-zowe-sdk";
import * as path from "path";
import * as lodash from "lodash";
import * as fs from "fs";
import { setupConfigToLoad } from "../../../../../../__tests__/src/TestUtil";
import { EventOperator, EventUtils } from "../../../../../events";
import { PersistenceValue } from "../../../../../security/src/doc/IDefaultCredentialManagerOptions";

const getIHandlerParametersObject = (): IHandlerParameters => {
    const x: any = {
        response: {
            data: {
                setMessage: jest.fn((_setMsgArgs) => {
                    // Nothing
                }),
                setObj: jest.fn((_setObjArgs) => {
                    // Nothing
                })
            },
            console: {
                log: jest.fn((_logs) => {
                    // Nothing
                }),
                error: jest.fn((_errors) => {
                    // Nothing
                }),
                errorHeader: jest.fn(() => undefined)
            }
        },
        arguments: {},
    };
    return x as IHandlerParameters;
};

const credentialManager: ICredentialManagerInit = {
    service: "Zowe",
    displayName: "imperativeTestCredentialManager",
    invalidOnFailure: false
};

const fakeConfig = config as IImperativeConfig;
const fakeProjPath = path.join(__dirname, "fakeapp.config.json");
const fakeProjUserPath = path.join(__dirname, "fakeapp.config.user.json");
const fakeGlobalPath = path.join(__dirname, ".fakeapp", "fakeapp.config.json");
const fakeGlobalUserPath = path.join(__dirname, ".fakeapp", "fakeapp.config.user.json");
const fakeUnrelatedPath = path.join(__dirname, "anotherapp.config.json");

const fakeSecureDataJson: any = {};
fakeSecureDataJson[fakeProjPath] = {"profiles.project_base.properties.secret": "fakeSecureValue"};
fakeSecureDataJson[fakeGlobalPath] = {"profiles.global_base.properties.secret": "fakeSecureValue"};

const fakeSecureData = Buffer.from(JSON.stringify(fakeSecureDataJson)).toString("base64");

describe("Configuration Set command handler", () => {
    let readFileSyncSpy: any;
    let writeFileSyncSpy: any;
    let existsSyncSpy: any;
    let searchSpy: any;
    let keytarGetPasswordSpy: any;
    let keytarSetPasswordSpy: any;
    let keytarDeletePasswordSpy: any;

    const configOpts: IConfigOpts = {
        vault: {
            load: (k: string): Promise<string> => {
                return CredentialManagerFactory.manager.load(k, true);
            },
            save: (k: string, v: any): Promise<void> => {
                return CredentialManagerFactory.manager.save(k, v);
            }
        }
    };

    beforeAll( async() => {
        keytarGetPasswordSpy = jest.spyOn(keytar, "getPassword");
        keytarSetPasswordSpy = jest.spyOn(keytar, "setPassword");
        keytarDeletePasswordSpy = jest.spyOn(keytar, "deletePassword");

        // Start mocking out some of the credential management functions
        // Any secure data being loaded will appear to be fakeSecureValue
        keytarGetPasswordSpy.mockResolvedValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();

        await CredentialManagerFactory.initialize(credentialManager); // Prepare config setup
    });

    beforeEach( async () => {
        ImperativeConfig.instance.loadedConfig = lodash.cloneDeep(fakeConfig);

        searchSpy = jest.spyOn(Config, "search");
        keytarGetPasswordSpy = jest.spyOn(keytar, "getPassword");
        keytarSetPasswordSpy = jest.spyOn(keytar, "setPassword");
        keytarDeletePasswordSpy = jest.spyOn(keytar, "deletePassword");

        jest.spyOn(EventUtils, "validateAppName").mockImplementation(jest.fn());
        jest.spyOn(EventOperator, "getZoweProcessor").mockReturnValue({emitZoweEvent: jest.fn()} as any);
    });

    afterEach( () => {
        jest.restoreAllMocks();
    });

    it("should secure a property and add it to the project configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = true;
        params.arguments.property = "profiles.secured.properties.testProperty";
        params.arguments.value = "aSecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeProjPath] = {
            "profiles.secured.properties.testProperty": "aSecuredTestProperty",
            "profiles.project_base.properties.secret": "fakeSecureValue"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret; // Delete the secret
        delete compObj.profiles.secured.properties.testProperty; // Delete the new secret

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    describe("sensitive properties", () => {
        const setup = async (secure: boolean | undefined) => {
            const params = getIHandlerParametersObject();
            params.arguments.userConfig = undefined;
            params.arguments.globalConfig = undefined;
            params.arguments.secure = secure;
            params.arguments.property = "profiles.project_base.properties.password";
            params.arguments.value = "aPassword";

            keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
            keytarSetPasswordSpy.mockImplementation();
            keytarDeletePasswordSpy.mockImplementation();
            readFileSyncSpy = jest.spyOn(fs, "readFileSync");
            writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
            existsSyncSpy = jest.spyOn(fs, "existsSync");

            const eco = lodash.cloneDeep(expectedProjectConfigObject);
            eco.$schema = "./fakeapp.schema.json";
            // Make the password a plain text property so that it would not be secured by default
            eco.profiles.project_base.secure = [];
            readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
            existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
            writeFileSyncSpy.mockImplementation();
            searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath);

            await setupConfigToLoad(undefined, configOpts);
            writeFileSyncSpy.mockClear();
            return params;
        };

        it("should refuse to store a sensitive property in plain text by default", async () => {
            const params = await setup(undefined);
            await expect(new SetHandler().process(params)).rejects.toThrow(/sensitive and would be stored in plain text/);
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
        });

        it("should store a sensitive property in plain text when no credential manager is enabled", async () => {
            const params = await setup(undefined);
            jest.spyOn(ImperativeConfig.instance.config.api.secure, "loadFailed", "get").mockReturnValue(true);
            await new SetHandler().process(params);
            expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        });

        it("should store a sensitive property in plain text when --no-secure is passed", async () => {
            const params = await setup(false);
            await new SetHandler().process(params);
            expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        });

        it("should store a sensitive property securely when --secure is passed", async () => {
            const params = await setup(true);
            await new SetHandler().process(params);
            expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
            expect(writeFileSyncSpy.mock.calls[0][1]).not.toContain("aPassword");
        });
    });

    describe("default layer selection", () => {
        const originalStdinTty = process.stdin.isTTY;
        const originalStdoutTty = process.stdout.isTTY;
        const setTty = (isTty: boolean) => {
            Object.defineProperty(process.stdin, "isTTY", { value: isTty, configurable: true });
            Object.defineProperty(process.stdout, "isTTY", { value: isTty, configurable: true });
        };

        // existsPattern lists which of [project user, project, global user, global] exist
        const setup = async (existsPattern: boolean[], flags: { user?: boolean, global?: boolean } = {}, answers: string[] = []) => {
            const params = getIHandlerParametersObject();
            params.arguments.userConfig = flags.user;
            params.arguments.globalConfig = flags.global;
            params.arguments.secure = false;
            params.arguments.property = "profiles.global_base.properties.testProperty";
            params.arguments.value = "aTestProperty";
            const promptSpy = jest.fn();
            answers.forEach((answer) => promptSpy.mockResolvedValueOnce(answer));
            (params.response.console as any).prompt = promptSpy;

            keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
            keytarSetPasswordSpy.mockImplementation();
            keytarDeletePasswordSpy.mockImplementation();
            readFileSyncSpy = jest.spyOn(fs, "readFileSync");
            writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
            existsSyncSpy = jest.spyOn(fs, "existsSync");

            const eco = lodash.cloneDeep(expectedGlobalConfigObject);
            eco.$schema = "./fakeapp.schema.json";
            existsPattern.filter(Boolean).forEach(() => readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco)));
            existsPattern.forEach((exists) => existsSyncSpy.mockReturnValueOnce(exists));
            existsSyncSpy.mockReturnValue(false);
            writeFileSyncSpy.mockImplementation();
            searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath);

            await setupConfigToLoad(undefined, configOpts);
            writeFileSyncSpy.mockClear();
            return { params, promptSpy };
        };
        const ONLY_GLOBAL = [false, false, false, true];

        afterEach(() => {
            Object.defineProperty(process.stdin, "isTTY", { value: originalStdinTty, configurable: true });
            Object.defineProperty(process.stdout, "isTTY", { value: originalStdoutTty, configurable: true });
        });

        it("should use the project config without prompting when there is no interactive terminal", async () => {
            setTty(false);
            const { params, promptSpy } = await setup(ONLY_GLOBAL);
            await new SetHandler().process(params);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjPath);
        });

        it("should use the project config without prompting when no config exists", async () => {
            setTty(true);
            const { params, promptSpy } = await setup([false, false, false, false]);
            await new SetHandler().process(params);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjPath);
        });

        it("should use the project config without prompting when the project config is the highest layer", async () => {
            setTty(true);
            const { params, promptSpy } = await setup([false, true, false, true]);
            await new SetHandler().process(params);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjPath);
        });

        it("should not prompt when a layer flag is specified", async () => {
            setTty(true);
            const { params, promptSpy } = await setup(ONLY_GLOBAL, { global: true });
            await new SetHandler().process(params);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeGlobalPath);
        });

        it("should not prompt when a layer flag is explicitly false", async () => {
            setTty(true);
            const { params, promptSpy } = await setup(ONLY_GLOBAL, { user: false });
            await new SetHandler().process(params);
            expect(promptSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjPath);
        });

        it("should prompt and default to the project config when the highest layer is not the project config", async () => {
            setTty(true);
            const { params, promptSpy } = await setup(ONLY_GLOBAL, {}, [""]);
            await new SetHandler().process(params);
            expect(promptSpy).toHaveBeenCalledTimes(1);
            expect(promptSpy.mock.calls[0][0]).toContain("1) Project config");
            expect(promptSpy.mock.calls[0][0]).toContain("[default]");
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjPath);
        });

        it("should prompt and use the selected layer", async () => {
            setTty(true);
            const { params, promptSpy } = await setup(ONLY_GLOBAL, {}, ["2"]);
            await new SetHandler().process(params);
            expect(promptSpy).toHaveBeenCalledTimes(1);
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeGlobalPath);
        });

        it("should only offer user layers that exist", async () => {
            setTty(true);
            const ctx = await setup(ONLY_GLOBAL, {}, [""]);
            await new SetHandler().process(ctx.params);
            const question: string = ctx.promptSpy.mock.calls[0][0];
            expect(question).toContain("highest-priority existing config is the global config");
            expect(question).toContain("1) Project config");
            expect(question).toContain("2) Global config");
            expect(question).not.toContain("user config");
        });

        it("should offer the project user config when it exists", async () => {
            setTty(true);
            const { params, promptSpy } = await setup([true, false, false, true], {}, ["2"]);
            await new SetHandler().process(params);
            const question: string = promptSpy.mock.calls[0][0];
            expect(question).toContain("highest-priority existing config is the project user config");
            expect(question).toContain("2) Project user config");
            expect(question).toContain("3) Global config");
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeProjUserPath);
        });

        it("should re-prompt after an invalid selection", async () => {
            setTty(true);
            const { params, promptSpy } = await setup(ONLY_GLOBAL, {}, ["9", "abc", "2"]);
            await new SetHandler().process(params);
            expect(promptSpy).toHaveBeenCalledTimes(3);
            expect(writeFileSyncSpy.mock.calls[0][0]).toBe(fakeGlobalPath);
        });

        it("should fail after repeated invalid selections", async () => {
            setTty(true);
            const { params } = await setup(ONLY_GLOBAL, {}, ["9", "9", "9"]);
            await expect(new SetHandler().process(params)).rejects.toThrow("No valid config layer was selected.");
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
        });
    });

    it("should secure a property and add it to the project user configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = true;
        params.arguments.globalConfig = false;
        params.arguments.secure = true;
        params.arguments.property = "profiles.secured.properties.testProperty";
        params.arguments.value = "aSecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectUserConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(true).mockReturnValue(false); // Only the user project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        fakeSecureDataExpectedJson[fakeProjUserPath] = {
            "profiles.secured.properties.testProperty": "aSecuredTestProperty"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret; // Delete the secret
        delete compObj.profiles.secured.properties.testProperty; // Delete the new secret

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1); // No pre-existing secure values, only the combine
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjUserPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should secure a property and add it to the global configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = true;
        params.arguments.secure = true;
        params.arguments.property = "profiles.secured.properties.testProperty";
        params.arguments.value = "aSecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedGlobalConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(false)
            .mockReturnValueOnce(true).mockReturnValue(false); // Only the global project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeGlobalUserPath).mockReturnValueOnce(fakeGlobalPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeGlobalPath];
        fakeSecureDataExpectedJson[fakeGlobalPath] = {
            "profiles.secured.properties.testProperty": "aSecuredTestProperty",
            "profiles.global_base.properties.secret": "fakeSecureValue"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.global_base.properties.secret; // Delete the secret
        delete compObj.profiles.secured.properties.testProperty; // Delete the new secret

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeGlobalPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should secure a property and add it to the global user configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = true;
        params.arguments.globalConfig = true;
        params.arguments.secure = true;
        params.arguments.property = "profiles.secured.properties.testProperty";
        params.arguments.value = "aSecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedGlobalUserConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(false)
            .mockReturnValueOnce(true).mockReturnValue(false); // Only the global user project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeGlobalUserPath).mockReturnValueOnce(fakeGlobalPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        fakeSecureDataExpectedJson[fakeGlobalUserPath] = {
            "profiles.secured.properties.testProperty": "aSecuredTestProperty"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.global_base.properties.secret; // Delete the secret
        delete compObj.profiles.secured.properties.testProperty; // Delete the new secret

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1); // No pre-existing secure values, only the combine
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeGlobalUserPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define an insecure property and add it to the project configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = false;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = "anUnsecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define an insecure property and add it to the project user configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = true;
        params.arguments.globalConfig = false;
        params.arguments.secure = false;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = "anUnsecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectUserConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(true).mockReturnValue(false); // Only the global user project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeGlobalUserPath).mockReturnValueOnce(fakeGlobalPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1); // No pre-existing secure values, only the combine
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeGlobalUserPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define an insecure property and add it to the global configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = true;
        params.arguments.secure = false;
        params.arguments.property = "profiles.global_base.properties.secret";
        params.arguments.value = "anUnsecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedGlobalConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(false).mockReturnValueOnce(false)
            .mockReturnValueOnce(true).mockReturnValue(false); // Only the global project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeGlobalUserPath).mockReturnValueOnce(fakeGlobalPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeGlobalPath];
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeGlobalPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define an insecure property and add it to the global user configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = true;
        params.arguments.globalConfig = true;
        params.arguments.secure = false;
        params.arguments.property = "profiles.global_base.properties.secret";
        params.arguments.value = "anUnsecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedGlobalUserConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(false)
            .mockReturnValueOnce(true).mockReturnValue(false); // Only the global user project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeGlobalUserPath).mockReturnValueOnce(fakeGlobalPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1); // No pre-existing secure values, only the combine
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeGlobalUserPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define an insecure property and add it to the project configuration while keeping other secure props", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = false;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = "anUnsecuredTestProperty";

        const testKeystoreJson = lodash.cloneDeep(fakeSecureDataJson);
        testKeystoreJson[fakeUnrelatedPath] = {"profiles.project_base.properties.secret": "anotherFakeSecureValue"};
        const testKeystore = Buffer.from(JSON.stringify(testKeystoreJson)).toString("base64");


        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(testKeystore);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeUnrelatedPath] = {"profiles.project_base.properties.secret": "anotherFakeSecureValue"};
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should prompt for a property and add it to the project configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = false;
        params.arguments.property = "profiles.secured.properties.info";


        const promptSpy = jest.fn(() => "anUnsecuredTestProperty");
        (params.response.console as any).prompt = promptSpy;

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        // ConfigSecure.save() deletes and adds back this secure entry, which changes the order
        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeProjPath] = {
            "profiles.project_base.properties.secret": "fakeSecureValue"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret;

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(promptSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
        expect(compObj.profiles.secured.properties.info).toEqual("anUnsecuredTestProperty");
    });

    it("should allow you to define a property and add it to the project configuration with secure equal to null and secure it", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = null;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = "aSecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeProjPath] = {
            "profiles.project_base.properties.secret": "aSecuredTestProperty"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret;

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define a property and add it to the project configuration with secure equal to null and not secure it", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = null;
        params.arguments.property = "profiles.secured.properties.info";
        params.arguments.value = "anUnsecuredTestProperty";

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        // ConfigSecure.save() deletes and adds back this secure entry, which changes the order
        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeProjPath] = {
            "profiles.project_base.properties.secret": "fakeSecureValue"
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret;

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define a property as json and add it to the project configuration", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = true;
        params.arguments.json = true;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = '{"fakeProp":"fakeVal"}';

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();

        await handler.process(params);

        const fakeSecureDataExpectedJson: { [key: string]: any} = lodash.cloneDeep(fakeSecureDataJson);
        delete fakeSecureDataExpectedJson[fakeProjPath];
        fakeSecureDataExpectedJson[fakeProjPath] = {
            "profiles.project_base.properties.secret": {"fakeProp": "fakeVal"}
        };
        const fakeSecureDataExpected = Buffer.from(JSON.stringify(fakeSecureDataExpectedJson)).toString("base64");


        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret;

        if (process.platform === "win32") {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(4);
        } else {
            expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(3);
        }
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledWith("Zowe", "secure_config_props", fakeSecureDataExpected, PersistenceValue.Enterprise);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(1);
        expect(writeFileSyncSpy).toHaveBeenNthCalledWith(1, fakeProjPath, JSON.stringify(compObj, null, 4)); // Config
    });

    it("should allow you to define a property as json and not add it to the project configuration if it is bad", async () => {
        const handler = new SetHandler();
        const params = getIHandlerParametersObject();

        params.arguments.userConfig = false;
        params.arguments.globalConfig = false;
        params.arguments.secure = true;
        params.arguments.json = true;
        params.arguments.property = "profiles.project_base.properties.secret";
        params.arguments.value = '{"fakeProp"::"fakeVal"}';

        // Start doing fs mocks
        // And the prompting of the secure handler
        keytarGetPasswordSpy.mockReturnValue(fakeSecureData);
        keytarSetPasswordSpy.mockImplementation();
        keytarDeletePasswordSpy.mockImplementation();
        readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        existsSyncSpy = jest.spyOn(fs, "existsSync");

        const eco = lodash.cloneDeep(expectedProjectConfigObject);
        eco.$schema = "./fakeapp.schema.json";

        readFileSyncSpy.mockReturnValueOnce(JSON.stringify(eco));
        existsSyncSpy.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false); // Only the project config exists
        writeFileSyncSpy.mockImplementation();
        searchSpy.mockReturnValueOnce(fakeProjUserPath).mockReturnValueOnce(fakeProjPath); // Give search something to return

        await setupConfigToLoad(undefined, configOpts); // Setup the config

        // We aren't testing the config initialization - clear the spies
        searchSpy.mockClear();
        writeFileSyncSpy.mockClear();
        existsSyncSpy.mockClear();
        readFileSyncSpy.mockClear();
        let error: any;

        try {
            await handler.process(params);
        } catch (err) {
            error = err;
        }

        const compObj: any = {};
        // Make changes to satisfy what would be stored on the JSON
        compObj.$schema = "./fakeapp.schema.json"; // Fill in the name of the schema file, and make it first
        lodash.merge(compObj, ImperativeConfig.instance.config.properties); // Add the properties from the config
        delete compObj.profiles.project_base.properties.secret;

        expect(error).toBeDefined();
        expect(error.message).toContain("could not parse JSON value");
        expect(error.message).toContain("Unexpected token :");
        expect(keytarDeletePasswordSpy).toHaveBeenCalledTimes(0);
        expect(keytarGetPasswordSpy).toHaveBeenCalledTimes(1);
        expect(keytarSetPasswordSpy).toHaveBeenCalledTimes(0);
        expect(writeFileSyncSpy).toHaveBeenCalledTimes(0);
    });
});
