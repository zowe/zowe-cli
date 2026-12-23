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
import * as path from "path";
import * as url from "url";
import * as JSONC from "comment-json";
import * as lodash from "lodash";
import ImportHandler from "../../../../src/config/cmd/import/import.handler";
import { IHandlerParameters } from "../../../../../cmd";
import { Config, ConfigConstants, IConfig } from "../../../../../config";
import { ISession, RestClient } from "../../../../../rest";
import { ImperativeConfig, ImperativeError, IO } from "../../../../..";
import { expectedProjectConfigObject, expectedSchemaObject } from
    "../../../../../../__tests__/__integration__/imperative/__tests__/__integration__/cli/config/__resources__/expectedObjects";

jest.mock("fs");
let originalCI: any;
const expectedConfigText = JSONC.stringify(expectedProjectConfigObject, null, ConfigConstants.INDENT);
const expectedConfigObjectWithoutSchema = lodash.omit(expectedProjectConfigObject, "$schema");
const expectedConfigTextWithoutSchema = JSONC.stringify(expectedConfigObjectWithoutSchema, null, ConfigConstants.INDENT);
const expectedSchemaText = JSONC.stringify(expectedSchemaObject, null, ConfigConstants.INDENT);
const promptSpy = jest.fn();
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
                errorHeader: jest.fn(() => undefined),
                prompt: promptSpy,
            }
        },
        arguments: {
            globalConfig: false,
            userConfig: false
        },
    };
    return x as IHandlerParameters;
};

describe("Configuration Import command handler", () => {
    beforeAll(() => {
        originalCI = process.env.CI;
        delete process.env.CI;
    });
    afterAll(() => {
        process.env.CI = originalCI;
    });
    describe("handler", () => {
        const readFileSyncSpy = jest.spyOn(fs, "readFileSync");
        const writeFileSyncSpy = jest.spyOn(fs, "writeFileSync");
        const downloadSchemaSpy = jest.spyOn(ImportHandler.prototype as any, "downloadSchema");
        const fetchConfigSpy = jest.spyOn(ImportHandler.prototype as any, "fetchConfig");
        let teamConfig: Config;

        beforeAll(() => {
            jest.spyOn(ImperativeConfig.instance, "config", "get").mockImplementation(() => teamConfig);
        });

        beforeEach(async () => {
            teamConfig = await Config.load("fakeapp");
            jest.spyOn(process, "cwd").mockReturnValueOnce(undefined);
            // fs is mocked, so report that no config file exists on disk yet for the write trust check
            jest.spyOn(fs, "lstatSync").mockReturnValue(undefined);
        });

        afterEach(() => {
            // Locked imports return before consuming the one-time cwd mock.
            jest.mocked(process.cwd).mockRestore();
            jest.clearAllMocks();
        });

        afterAll(() => {
            jest.restoreAllMocks();
        });

        it("should reject a locked import before fetching the config or schema", async () => {
            jest.spyOn(teamConfig, "isLocked").mockReturnValue(true);
            const params = getIHandlerParametersObject();
            params.arguments.location = "https://example.com/fakeapp.config.json";
            params.arguments.overwrite = true;

            await expect(new ImportHandler().process(params)).rejects.toThrow(
                "Cannot run 'config import' because the 'lockConfig' setting prevents changes to configuration files."
            );
            expect(fetchConfigSpy).not.toHaveBeenCalled();
            expect(downloadSchemaSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
        });

        it("should import config from local file", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true);
            readFileSyncSpy.mockReturnValueOnce(expectedConfigTextWithoutSchema);
            writeFileSyncSpy.mockReturnValueOnce();

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = __dirname + "/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(readFileSyncSpy).toHaveBeenCalled();
            expect(fetchConfigSpy).not.toHaveBeenCalled();
            expect(downloadSchemaSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                expectedConfigTextWithoutSchema);
        });

        it("should import config with schema from local file", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true);
            readFileSyncSpy.mockReturnValueOnce(expectedConfigText);
            writeFileSyncSpy.mockReturnValueOnce();

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = __dirname + "/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(readFileSyncSpy).toHaveBeenCalled();
            expect(fetchConfigSpy).not.toHaveBeenCalled();
            expect(downloadSchemaSpy).toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                expectedConfigText);
        });

        it("should import config from web address", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false);
            writeFileSyncSpy.mockReturnValueOnce();
            fetchConfigSpy.mockResolvedValueOnce(expectedConfigObjectWithoutSchema);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "http://example.com/downloads/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(fetchConfigSpy).toHaveBeenCalled();
            expect(downloadSchemaSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                expectedConfigTextWithoutSchema);
        });

        it("should fetch from web address even if a matching local path exists", async () => {
            const existsSyncSpy = jest.spyOn(fs, "existsSync").mockReturnValue(true);
            writeFileSyncSpy.mockReturnValueOnce();
            fetchConfigSpy.mockResolvedValueOnce(expectedConfigObjectWithoutSchema);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "https://example.com/downloads/fakeapp.config.json";
            await new ImportHandler().process(params);
            existsSyncSpy.mockReset();

            expect(fetchConfigSpy).toHaveBeenCalled();
            expect(readFileSyncSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                expectedConfigTextWithoutSchema);
        });

        it("should import config from relative local path", async () => {
            readFileSyncSpy.mockReturnValueOnce(expectedConfigTextWithoutSchema);
            writeFileSyncSpy.mockReturnValueOnce();

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "./fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(readFileSyncSpy).toHaveBeenCalledWith(path.resolve("./fakeapp.config.json"), "utf-8");
            expect(fetchConfigSpy).not.toHaveBeenCalled();
        });

        it("should import config with schema from web address", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false);
            writeFileSyncSpy.mockReturnValueOnce();
            fetchConfigSpy.mockResolvedValueOnce(expectedProjectConfigObject);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "http://example.com/downloads/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(fetchConfigSpy).toHaveBeenCalled();
            expect(downloadSchemaSpy).toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                expectedConfigText);
        });

        it("should import config from web address and override session properties", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false);
            writeFileSyncSpy.mockReturnValueOnce();
            const restClientSpy = jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce("{}");

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments = {
                ...params.arguments,
                location: "http://example.com/downloads/fakeapp.config.json",
                user: "fakeUser",
                password: "fakePass",
                rejectUnauthorized: false
            };
            await new ImportHandler().process(params);

            const expectedSession: ISession = {
                hostname: "example.com",
                rejectUnauthorized: false,
                type: "basic",
                user: "fakeUser",
                password: "fakePass",
                base64EncodedAuth: Buffer.from("fakeUser:fakePass").toString("base64")
            };
            expect(restClientSpy.mock.calls[0][0].ISession).toMatchObject(expectedSession);
            expect(downloadSchemaSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalled();
        });

        it("should not import config that already exists", async () => {
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(true);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = __dirname + "/fakeapp.config.json";
            teamConfig.layerActive().exists = true;
            await new ImportHandler().process(params);

            expect(readFileSyncSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).not.toHaveBeenCalled();
        });

        it("should import config from web address but skip schema due to backtracking", async () => {
            const localConfigObject = structuredClone(expectedProjectConfigObject);
            localConfigObject.$schema = "./../imperative-test-cli.schema.json";
            const localConfigText = JSONC.stringify(localConfigObject, null, ConfigConstants.INDENT);

            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false);
            writeFileSyncSpy.mockReturnValueOnce();
            fetchConfigSpy.mockResolvedValueOnce(localConfigObject);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "http://example.com/downloads/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(fetchConfigSpy).toHaveBeenCalled();
            expect(downloadSchemaSpy).not.toHaveBeenCalled();
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                localConfigText);
        });


        it("should import config from web address and download schema from web address", async () => {
            const localConfigObject = structuredClone(expectedProjectConfigObject);
            const schemaFileBaseName = "from-url-imperative-test-cli.schema.json";
            localConfigObject.$schema = `./${schemaFileBaseName}`;
            const localConfigText = JSONC.stringify(localConfigObject, null, ConfigConstants.INDENT);
            jest.spyOn(fs, "existsSync").mockReturnValueOnce(false);
            writeFileSyncSpy.mockReturnValueOnce();
            fetchConfigSpy.mockResolvedValueOnce(localConfigObject);

            const params: IHandlerParameters = getIHandlerParametersObject();
            params.arguments.location = "http://example.com/downloads/fakeapp.config.json";
            await new ImportHandler().process(params);

            expect(fetchConfigSpy).toHaveBeenCalled();
            expect(downloadSchemaSpy).toHaveBeenCalledTimes(1);
            expect(writeFileSyncSpy).toHaveBeenCalledWith(path.join(process.cwd(), "fakeapp.config.json"),
                localConfigText);
        });
    });

    describe("fetch config", () => {
        const configUrl = "http://example.com/downloads/fakeapp.config.json";
        const fetchConfig = (ImportHandler.prototype as any).fetchConfig.bind({
            buildSession: jest.fn()
        });

        it("should successfully fetch config file that is valid JSON", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(expectedConfigText);
            const config: IConfig = await fetchConfig(new URL(configUrl));

            expect(config.profiles).toBeDefined();
            expect(config.defaults).toBeDefined();
            expect(config).toMatchObject(expectedProjectConfigObject);
        });

        it("should throw error when config file is not valid JSON", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce("invalid JSON");
            let config: IConfig;
            let error: any;
            try {
                config = await fetchConfig(new URL(configUrl));
            } catch (err) {
                error = err;
            }

            expect(config).toBeUndefined();
            expect(error).toBeDefined();
            expect(error.message).toContain("URL must point to a valid JSON file");
            expect(error.message).toContain("Unexpected token");
        });

        it("should throw error when REST client fails to fetch config file", async () => {
            jest.spyOn(RestClient, "getExpectString").mockRejectedValueOnce(new Error("invalid URL"));
            let config: IConfig;
            let error: any;
            try {
                config = await fetchConfig(new URL(configUrl));
            } catch (err) {
                error = err;
            }

            expect(config).toBeUndefined();
            expect(error).toBeDefined();
            expect(error.message).toContain("invalid URL");
        });
    });

    describe("download schema", () => {
        const schemaSrcPath = __dirname + "/fakeapp.schema1.json";
        const schemaDestPath = __dirname + "/fakeapp.schema2.json";
        const schemaUrl = "http://example.com/downloads/fakeapp.schema.json";
        const downloadSchema = (ImportHandler.prototype as any).downloadSchema.bind({
            buildSession: jest.fn(), 
            params: getIHandlerParametersObject()
        });
 
        afterEach(() => {
            jest.clearAllMocks();
        });
        it("should be able to copy the schema file from a local file", async () => {
            jest.spyOn(fs, "copyFileSync").mockReturnValueOnce();
            await downloadSchema(url.pathToFileURL(schemaSrcPath), schemaDestPath);

            expect(fs.copyFileSync).toHaveBeenCalledTimes(1);
        });

        it("should be able to download the schema file from a web address", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(expectedSchemaText);
            jest.spyOn(fs, "writeFileSync").mockReturnValueOnce();
            await downloadSchema(new URL(schemaUrl), schemaDestPath);

            expect(fs.writeFileSync).toHaveBeenCalledWith(schemaDestPath, expectedSchemaText);
        });

        it("should throw error when schema file is not valid JSON", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce("invalid JSON");
            let error: any;

            try {
                await downloadSchema(new URL(schemaUrl), schemaDestPath); // Normal execution
            } catch (err) {
                error = err;
            }

            expect(error).toBeDefined();
            expect(error.message).toContain("URL must point to a valid JSON file");
            expect(error.message).toContain("Unexpected token");
        });

        it("should throw error when REST client fails to fetch schema file", async () => {
            jest.spyOn(RestClient, "getExpectString").mockRejectedValueOnce(new Error("invalid URL"));
            let error;
            try {
                await downloadSchema(new URL(schemaUrl), schemaDestPath);
            } catch (err) {
                error = err;
            }

            expect(error).toBeDefined();
            expect(error.message).toContain("invalid URL");
        });

        it("should not write the schema file to disk from URL if it does not contain a $schema key", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(
                JSON.stringify({ "somethingNonSchema": "cool, puppy dogs" }));
            const error = new ImperativeError({
                msg: `The schema downloaded from example.com appears to be malformed. ` +
                    `It does not contain a '$schema' field.`
            });
            await expect(downloadSchema(new URL(schemaUrl), schemaDestPath)).rejects.toThrow(error);
        });

        it("should not write the schema file to disk from URL if its schema key does not have a string value", async () => {
            jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(
                JSON.stringify({ "$schema": { "not a string": "doesn't seem like a schema" } }));
            const error = new ImperativeError({
                msg: `The schema downloaded from example.com appears to be malformed. ` +
                    `It does not contain a '$schema' field.`
            });
            await expect(downloadSchema(new URL(schemaUrl), schemaDestPath)).rejects.toThrow(error);
        });

        it("should prompt the user if the destination file for the schema download from URL already exists," +
            " and not write the file if the user responds 'n'", async () => {
                promptSpy.mockResolvedValueOnce('n');
                jest.spyOn(IO, "existsSync").mockReturnValueOnce(true);
                jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(expectedSchemaText);
                jest.spyOn(fs, "writeFileSync").mockReturnValueOnce();
                expect(await downloadSchema(new URL(schemaUrl), schemaDestPath)).toBe(false);
                expect(promptSpy).toHaveBeenCalled();
                expect(fs.writeFileSync).not.toHaveBeenCalled();
            });

        it("should prompt the user if the destination file for the schema download from URL already exists," +
            " and write the file if the user responds 'y'", async () => {
                promptSpy.mockResolvedValueOnce('y');
                jest.spyOn(IO, "existsSync").mockReturnValueOnce(true);
                jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(expectedSchemaText);
                jest.spyOn(fs, "writeFileSync").mockReturnValueOnce();
                expect(await downloadSchema(new URL(schemaUrl), schemaDestPath)).toBe(true);
                expect(promptSpy).toHaveBeenCalled();
                expect(fs.writeFileSync).toHaveBeenCalled();
            });

        it("should NOT prompt the user if the destination schema path exists but we simulate a CI environment," +
            " then the schema file not should be written", async () => {
                process.env.CI = "yesIamInCI";
                jest.spyOn(IO, "existsSync").mockReturnValueOnce(true);
                jest.spyOn(RestClient, "getExpectString").mockResolvedValueOnce(expectedSchemaText);
                jest.spyOn(fs, "writeFileSync").mockReturnValueOnce();
                expect(await downloadSchema(new URL(schemaUrl), schemaDestPath)).toBe(false);
                expect(promptSpy).not.toHaveBeenCalled();
                expect(fs.writeFileSync).not.toHaveBeenCalled();
                process.env.CI = undefined;
            });

    });
});
