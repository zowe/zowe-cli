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

/* eslint-disable jest/expect-expect */
let expectedVal: unknown;
let returnedVal: unknown;

jest.mock("cross-spawn");
jest.mock("jsonfile");
jest.mock("../../../../src/plugins/utilities/PMFConstants");
jest.mock("../../../../../cmd/src/response/HandlerResponse");
jest.doMock("path", () => {
    const originalPath = jest.requireActual("path");
    return {
        ...originalPath,
        resolve: (...paths: string[]) => {
            if (paths[0] === expectedVal) {
                return returnedVal ? returnedVal : expectedVal;
            } else {
                return originalPath.resolve(...paths);
            }
        }
    };
});

import { HandlerResponse, IHandlerParameters } from "../../../../../cmd";
import { Console } from "../../../../../console";
import { ImperativeError } from "../../../../../error";
import * as npmInterface from "../../../../src/plugins/utilities/npm-interface";
import { PluginPostInstallError } from "../../../../src/plugins/utilities/npm-interface/install";
import { IssueSeverity, PluginIssues } from "../../../../src/plugins/utilities/PluginIssues";
import * as validatePlugin from "../../../../src/plugins/utilities/runValidatePlugin";
import InstallHandler from "../../../../src/plugins/cmd/install/install.handler";
import { IPluginJson } from "../../../../src/plugins/doc/IPluginJson";
import { Logger } from "../../../../../logger";
import * as jsonfile from "jsonfile";
import { PMFConstants } from "../../../../src/plugins/utilities/PMFConstants";
import { TextUtils } from "../../../../../utilities";
import { NpmRegistryUtils } from "../../../../src/plugins/utilities/NpmFunctions";
import * as spawn from "cross-spawn";

describe("Plugin Management Facility install handler", () => {

    // Objects created so types are correct.
    const origGetRegistry = jest.requireActual("../../../../src/plugins/utilities/NpmFunctions").NpmRegistryUtils.getRegistry;
    const mocks = {
        npmLogin: jest.spyOn(NpmRegistryUtils, "npmLogin"),
        getRegistry: jest.spyOn(NpmRegistryUtils, "getRegistry"),
        getScopeRegistry: jest.spyOn(NpmRegistryUtils as any, "getScopeRegistry"),
        readFileSync: jest.spyOn(jsonfile, "readFileSync"),
        writeFileSync: jest.spyOn(jsonfile, "writeFileSync"),
        install: jest.spyOn(npmInterface, "install"),
        runValidatePlugin: jest.spyOn(validatePlugin, "runValidatePlugin"),
    };

    // two plugin set of values
    const packageName = "a";
    const packageVersion = "1.2.3";
    const packageRegistry = "https://registry.npmjs.org/";

    const packageName2 = "b";
    const packageVersion2 = "13.1.2";
    const packageRegistry2 = "https://zowe.jfrog.io/zowe/api/npm/npm-release/";

    const finalValidationMsg = "The final message from runPluginValidation";

    beforeEach(() => {
        // Mocks need cleared after every test for clean test runs
        jest.clearAllMocks();

        // This needs to be mocked before running process function of uninstall handler
        jest.spyOn(Logger, "getImperativeLogger").mockReturnValue(new Logger(new Console()));
        mocks.getRegistry.mockReturnValue(packageRegistry);
        mocks.readFileSync.mockReturnValue({});
        mocks.runValidatePlugin.mockReturnValue(finalValidationMsg);
        mocks.install.mockImplementation();
        expectedVal = undefined;
        returnedVal = undefined;
    });

    afterAll(() => {
        jest.restoreAllMocks();
    });

    /**
     *  Create object to be passed to process function
     *
     * @returns {IHandlerParameters}
     */
    const getIHandlerParametersObject = (): IHandlerParameters => {
        const x: any = {
            response: new (HandlerResponse as any)(),
            arguments: {
                package: [],
                file: undefined
            },
        };
        return x as IHandlerParameters;
    };

    /**
     * Validates that an getRegistry was called
     * when registry needed based on the parameters passed.
     */
    const wasGetRegistryCalled = () => {
        expect(mocks.getRegistry).toHaveBeenCalled();
    };

    /**
     * Validates that an npmLogin was called
     * when login needed based on the parameters passed.
     */
    const wasNpmLoginCallValid = (registry: string) => {
        wasGetRegistryCalled();
        expect(mocks.npmLogin).toHaveBeenCalledWith(registry);
    };

    /**
     * Validates that an install call was valid based on the parameters passed.
     *
     * @param {string}   packageLocation        expected package location that install was called with.
     * @param {string}   registry               expected registry that install was called with.
     * @param {boolean} [installFromFile=false] was the install expected to have been determined from
     *                                          a file and not passed packages.
     * @param {boolean} [verbose=false]        was verbose mode expected to be enabled.
     * @param {object}  [extraNpmArgs={}]      additional npm arguments expected to be passed.
     * @param {string}  [allowScripts=undefined] the value of allow-scripts expected to be passed.
     */
    const wasInstallCallValid = (
        packageLocation: string,
        registry: string,
        installFromFile = false,
        verbose: boolean | undefined = undefined,
        extraNpmArgs = {},
        allowScripts: string | undefined = undefined,
    ) => {
        if (installFromFile) {
            expect(mocks.install).toHaveBeenCalledWith(
                packageLocation, { location: registry, npmArgs: { registry, ...extraNpmArgs } }, true, verbose, allowScripts
            );
        } else {
            expect(mocks.install).toHaveBeenCalledWith(
                packageLocation, { location: registry, npmArgs: { registry, ...extraNpmArgs } }, false, verbose, allowScripts
            );
        }
    };

    /**
     * Checks that the install successful message was written.
     *
     * @param {IHandlerParameters} params The parameters that were passed to the
     *                                    process function.
     */
    const wasInstallSuccessful = (params: IHandlerParameters) => {
        // get the text of the last message that was displayed
        expect(params.response.console.log).toHaveBeenLastCalledWith(
            expect.stringContaining(finalValidationMsg)
        );
    };

    /**
     * Validates that the readFileSync was called with the proper file name.
     *
     * @param {string} expectedFile The JSON file name
     */
    const wasReadFileSyncCallValid = (expectedFile: string) => {
        expect(mocks.readFileSync).toHaveBeenCalledWith(
            expectedFile
        );
    };

    it("should install from specified JSON file", async () => {
        // plugin definitions mocking file contents
        const fileJson: IPluginJson = {
            a: {
                package: packageName,
                location: "",
                version: packageVersion
            },
            plugin2: {
                package: packageName2,
                location: packageRegistry2,
                version: packageVersion2
            }
        };

        // Override the return value for this test only
        mocks.readFileSync.mockReturnValueOnce(fileJson);
        mocks.install
            .mockResolvedValueOnce("a")
            .mockResolvedValueOnce("plugin2");

        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = [];
        params.arguments.file = "prod-plugins.json";

        const resolveVal = `/some/test/directory/${params.arguments.file}`;
        expectedVal = params.arguments.file;
        returnedVal = resolveVal;

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        expect(mocks.install).toHaveBeenCalledTimes(2);
        wasInstallCallValid(`${fileJson.a.package}@${fileJson.a.version}`, packageRegistry, true);
        wasInstallCallValid(fileJson.plugin2.package, packageRegistry2, true);

        expect(mocks.runValidatePlugin).toHaveBeenCalledTimes(2);
        expect(mocks.runValidatePlugin).toHaveBeenCalledWith("a");
        expect(mocks.runValidatePlugin).toHaveBeenCalledWith("plugin2");

        // Validate that the read was correct
        wasReadFileSyncCallValid(resolveVal);

        wasInstallSuccessful(params);
    });

    it("should install single package with file specified which is an error", async () => {
        const handler = new InstallHandler();
        const chalk = TextUtils.chalk;
        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.file = "plugin.json";
        let expectedError: ImperativeError = new ImperativeError({
            msg: "fake-error-message",
        });

        try {
            await handler.process(params);
        } catch (e) {
            expectedError = e;
        }

        expect(expectedError).toEqual( new ImperativeError({
            msg: `Option ${chalk.yellow.bold("--file")} can not be specified if positional ${chalk.yellow.bold("package...")} is as well. ` +
                `They are mutually exclusive.`
        }));

    });

    it("should install single package", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        // Check that install worked as expected
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry);

        // Check that success is output
        wasInstallSuccessful(params);
    });

    it("should install single package with registry specified", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.registry = "http://localhost:4873/";

        await handler.process(params as IHandlerParameters);

        // Validate the call to install with specified plugin and registry
        wasInstallCallValid(params.arguments.plugin[0], params.arguments.registry);

        wasInstallSuccessful(params);
    });

    it("should install single package with registry and login specified", async () => {
        mocks.npmLogin.mockReturnValueOnce();
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.registry = "http://localhost:4873/";
        params.arguments.login = true;

        await handler.process(params as IHandlerParameters);

        // Validate the call to login
        wasNpmLoginCallValid(packageRegistry);

        // Check that install worked as expected
        wasInstallCallValid(params.arguments.plugin[0], params.arguments.registry);

        // Check that success is output
        wasInstallSuccessful(params);
    });

    it("should install multiple packages", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1", "sample2", "sample3"];

        await handler.process(params as IHandlerParameters);

        // Validate the install
        wasGetRegistryCalled();

        // Validate that install was called with each of these values
        expect(mocks.install).toHaveBeenCalledTimes(params.arguments.plugin.length);
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry);
        wasInstallCallValid(params.arguments.plugin[1], packageRegistry);
        wasInstallCallValid(params.arguments.plugin[2], packageRegistry);

        wasInstallSuccessful(params);
    });

    it.each(["arguments", "file"])("should continue installing plugins after a post-install failure when using %s", async (source) => {
        const params = getIHandlerParametersObject();
        if (source === "arguments") {
            params.arguments.plugin = [packageName, packageName2];
        } else {
            params.arguments.file = "plugins.json";
            mocks.readFileSync.mockReturnValueOnce({
                [packageName]: { package: packageName, version: packageVersion },
                [packageName2]: { package: packageName2, version: packageVersion2 }
            });
        }
        const hookError = new PluginPostInstallError(packageName, new Error("The hook failed"));
        mocks.install.mockRejectedValueOnce(hookError).mockResolvedValueOnce(packageName2);
        const recordIssue = jest.spyOn(PluginIssues.instance, "recordIssue").mockImplementation();

        try {
            await expect(new InstallHandler().process(params)).rejects.toThrow(/post-install actions failed/);
            expect(mocks.install).toHaveBeenCalledTimes(2);
            expect(recordIssue).toHaveBeenCalledWith(packageName, IssueSeverity.CMD_ERROR, expect.stringContaining("The hook failed"));
            expect(mocks.runValidatePlugin).toHaveBeenCalledTimes(1);
            expect(mocks.runValidatePlugin).toHaveBeenCalledWith(packageName2);
        } finally {
            recordIssue.mockRestore();
        }
    });

    it("should return with proper message when install from empty plugins.json", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = [];

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        // Validate that the read was correct
        wasReadFileSyncCallValid(PMFConstants.instance.PLUGIN_JSON);

        expect(params.response.console.log).toHaveBeenCalledWith("\nNo packages were found in " +
            PMFConstants.instance.PLUGIN_JSON + ", so no plugins were installed.");
    });

    it("should handle an error during the install", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];

        const installError = new Error("This is a test");

        let expectedError: ImperativeError = new ImperativeError({
            msg: "fake-error-message",
        });

        mocks.install.mockImplementationOnce(() => {
            throw installError;
        });

        try {
            await handler.process(params);
        } catch (e) {
            expectedError = e;
        }

        expect(expectedError).toBeInstanceOf(ImperativeError);
        expect(expectedError.message).toBe("Plug-in installation failed.");
    });

    it("should handle an error in spawned process", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];

        let expectedError: ImperativeError = new ImperativeError({
            msg: "fake-error-message",
        });

        jest.spyOn(spawn, "sync").mockReturnValueOnce({ status: 1 } as any);
        mocks.getRegistry.mockImplementationOnce(origGetRegistry);

        try {
            await handler.process(params);
        } catch (e) {
            expectedError = e;
        }

        expect(expectedError).toBeInstanceOf(ImperativeError);
        expect(expectedError.additionalDetails).toContain("Command that failed:");
        expect(expectedError.additionalDetails).toContain("npm");
        expect(expectedError.additionalDetails).toContain("config get registry");
        expect(expectedError.additionalDetails).toContain("Exit code = 1");
        expect(expectedError.additionalDetails).toContain("If you are using an NPM registry, " +
            "confirm that NPM can access the registry with the following command:"
        );
        expect(expectedError.additionalDetails).toContain("npm view <your_desired_package_name>");
        expect(expectedError.additionalDetails).toContain("Confirm that NPM can download your package from your registry:");
        expect(expectedError.additionalDetails).toContain("npm pack <your_desired_package_name>");
    });
    it("should handle installed plugins via package name", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["@public/sample1"];

        mocks.getScopeRegistry.mockReturnValueOnce("publicRegistryUrl");

        try {
            await handler.process(params);
        } catch (e) {
            expect(e).toBeUndefined();
        }

        wasInstallCallValid("@public/sample1", packageRegistry, false, undefined, { "@public:registry": "publicRegistryUrl" });
    });
    it("should handle installed plugins via project/directory", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["path/to/dir"];

        try{
            await handler.process(params);
        }
        catch(e){
            expect(e).toBeUndefined();
        }

        wasInstallCallValid("path/to/dir", "path/to/dir", false, undefined, { registry: packageRegistry });
    });
    it("should handle installed plugins via tarball file", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["path/to/dir/file.tgz"];

        try{
            await handler.process(params);
        }
        catch(e){
            expect(e).toBeUndefined();
        }

        wasInstallCallValid("path/to/dir/file.tgz", "path/to/dir/file.tgz", false, undefined, { registry: packageRegistry });
    });
    it("should handle multiple installed plugins via tarball, directory, and registry", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["@public/sample1", "@private/sample1", "path/to/dir", "path/to/dir/file.tgz"];
        mocks.getScopeRegistry.mockReturnValueOnce("publicRegistryUrl");
        mocks.getScopeRegistry.mockReturnValueOnce("privateRegistryUrl");

        try{
            await handler.process(params);
        }
        catch(e){
            expect(e).toBeUndefined();
        }

        expect(mocks.install).toHaveBeenCalledTimes(params.arguments.plugin.length);
        wasInstallCallValid("@public/sample1", packageRegistry, false, undefined, { "@public:registry": "publicRegistryUrl" });
        wasInstallCallValid("@private/sample1", packageRegistry, false, undefined, { "@private:registry": "privateRegistryUrl" });
        wasInstallCallValid("path/to/dir", "path/to/dir", false, undefined, { registry: packageRegistry });
        wasInstallCallValid("path/to/dir/file.tgz", "path/to/dir/file.tgz", false, undefined, { registry: packageRegistry });
    });

    it("should install single package with verbose option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.verbose = true;

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        // Check that install was called with verbose=true
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry, false, true, {});

        // Check that verbose separator line was printed
        expect(params.response.console.log).toHaveBeenCalledWith("_______________________________________________________________");

        // Check that success is output
        wasInstallSuccessful(params);
    });

    it("should install multiple packages with verbose option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1", "sample2"];
        params.arguments.verbose = true;

        await handler.process(params as IHandlerParameters);

        // Validate the install
        wasGetRegistryCalled();

        // Validate that install was called with verbose=true for each package
        expect(mocks.install).toHaveBeenCalledTimes(params.arguments.plugin.length);
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry, false, true, {});
        wasInstallCallValid(params.arguments.plugin[1], packageRegistry, false, true, {});

        // Check that verbose separator lines were printed (twice, once for each package)
        expect(params.response.console.log).toHaveBeenCalledWith("_______________________________________________________________");

        wasInstallSuccessful(params);
    });

    it("should install from JSON file with verbose option", async () => {
        // plugin definitions mocking file contents
        const fileJson: IPluginJson = {
            a: {
                package: packageName,
                location: "",
                version: packageVersion
            },
            plugin2: {
                package: packageName2,
                location: packageRegistry2,
                version: packageVersion2
            }
        };

        // Override the return value for this test only
        mocks.readFileSync.mockReturnValueOnce(fileJson);
        mocks.install
            .mockResolvedValueOnce("a")
            .mockResolvedValueOnce("plugin2");

        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = [];
        params.arguments.file = "prod-plugins.json";
        params.arguments.verbose = true;

        const resolveVal = `/some/test/directory/${params.arguments.file}`;
        expectedVal = params.arguments.file;
        returnedVal = resolveVal;

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        expect(mocks.install).toHaveBeenCalledTimes(2);

        // Check that install was called with verbose=true for file installs
        wasInstallCallValid(`${fileJson.a.package}@${fileJson.a.version}`, packageRegistry, true, true, {});
        wasInstallCallValid(fileJson.plugin2.package, packageRegistry2, true, true, {});

        expect(mocks.runValidatePlugin).toHaveBeenCalledTimes(2);
        expect(mocks.runValidatePlugin).toHaveBeenCalledWith("a");
        expect(mocks.runValidatePlugin).toHaveBeenCalledWith("plugin2");

        // Check that verbose separator lines were printed
        expect(params.response.console.log).toHaveBeenCalledWith("_______________________________________________________________");

        // Validate that the read was correct
        wasReadFileSyncCallValid(resolveVal);

        wasInstallSuccessful(params);
    });

    it("should install package with verbose and registry options", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.registry = "http://localhost:4873/";
        params.arguments.verbose = true;

        await handler.process(params as IHandlerParameters);

        // Validate the call to install with specified plugin, registry, and verbose=true
        wasInstallCallValid(params.arguments.plugin[0], params.arguments.registry, false, true, {});

        // Check that verbose separator line was printed
        expect(params.response.console.log).toHaveBeenCalledWith("_______________________________________________________________");

        wasInstallSuccessful(params);
    });

    it("should install scoped package with verbose option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["@public/sample1"];
        params.arguments.verbose = true;

        mocks.getScopeRegistry.mockReturnValueOnce("publicRegistryUrl");

        await handler.process(params);

        // Check that install was called with verbose=true and scoped registry
        wasInstallCallValid("@public/sample1", packageRegistry, false, true, { "@public:registry": "publicRegistryUrl" });

        // Check that verbose separator line was printed
        expect(params.response.console.log).toHaveBeenCalledWith("_______________________________________________________________");

        wasInstallSuccessful(params);
    });

    it("should install single package with allow-scripts option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1"];
        params.arguments.allowScripts = "ibm_db";

        await handler.process(params as IHandlerParameters);

        // Check that install was called with allowScripts set to "ibm_db"
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry, false, undefined, {}, "ibm_db");

        wasInstallSuccessful(params);
    });

    it("should install multiple packages with allow-scripts option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = ["sample1", "sample2"];
        params.arguments.allowScripts = "pkg1,pkg2,ibm_db";

        await handler.process(params as IHandlerParameters);

        // Validate the install
        wasGetRegistryCalled();

        // Validate that install was called with the same allow-scripts list for each package
        expect(mocks.install).toHaveBeenCalledTimes(params.arguments.plugin.length);
        wasInstallCallValid(params.arguments.plugin[0], packageRegistry, false, undefined, {}, "pkg1,pkg2,ibm_db");
        wasInstallCallValid(params.arguments.plugin[1], packageRegistry, false, undefined, {}, "pkg1,pkg2,ibm_db");

        wasInstallSuccessful(params);
    });

    it("should install from JSON file with allow-scripts option", async () => {
        const fileJson: IPluginJson = {
            a: {
                package: packageName,
                location: "",
                version: packageVersion
            }
        };

        mocks.readFileSync.mockReturnValueOnce(fileJson);
        mocks.install.mockResolvedValueOnce("a");

        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = [];
        params.arguments.file = "prod-plugins.json";
        params.arguments.allowScripts = "ibm_db";

        const resolveVal = `/some/test/directory/${params.arguments.file}`;
        expectedVal = params.arguments.file;
        returnedVal = resolveVal;

        await handler.process(params as IHandlerParameters);

        wasInstallCallValid(`${fileJson.a.package}@${fileJson.a.version}`, packageRegistry, true, undefined, {}, "ibm_db");

        wasInstallSuccessful(params);
    });

    it("should install from empty plugins.json with verbose option", async () => {
        const handler = new InstallHandler();

        const params = getIHandlerParametersObject();
        params.arguments.plugin = [];
        params.arguments.verbose = true;

        await handler.process(params as IHandlerParameters);

        // Validate the call to get the registry value
        wasGetRegistryCalled();

        // Validate that the read was correct
        wasReadFileSyncCallValid(PMFConstants.instance.PLUGIN_JSON);

        // Should not attempt any installs for empty file
        expect(mocks.install).not.toHaveBeenCalled();

        expect(params.response.console.log).toHaveBeenCalledWith("\nNo packages were found in " +
            PMFConstants.instance.PLUGIN_JSON + ", so no plugins were installed.");
    });
});
