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

import EditHandler from "../../../../src/config/cmd/edit/edit.handler";
import { IHandlerParameters } from "../../../../../cmd";
import { CliUtils, ImperativeConfig, ProcessUtils } from "../../../../../utilities";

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
        arguments: {
            globalConfig: false,
            userConfig: false
        },
    };
    return x as IHandlerParameters;
};

describe("Configuration Edit command handler", () => {
    const mockConfigGetLayer = jest.fn().mockReturnValue({ exists: true, path: "fake" });

    beforeAll(() => {
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            commandLine: "config edit",
            config: {
                isLocked: jest.fn().mockReturnValue(false),
                api: {
                    layers: {
                        activate: jest.fn(),
                        get: mockConfigGetLayer
                    }
                }
            },
            loadedConfig: {},
            rootCommandName: "test-cli"
        } as any);
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    it("should not open config file that does not exist", async () => {
        const handler = new EditHandler();
        mockConfigGetLayer.mockReturnValueOnce({ exists: false });
        const params = getIHandlerParametersObject();
        const consoleLogSpy = jest.spyOn(params.response.console, "log");

        await handler.process(params);
        expect(consoleLogSpy).toHaveBeenCalled();
        expect(consoleLogSpy.mock.calls[0][0]).toContain("File does not exist");
    });

    it("should not suggest init when a locked config file is missing", async () => {
        const params = getIHandlerParametersObject();
        mockConfigGetLayer.mockReturnValueOnce({ exists: false, path: "fake" });
        jest.spyOn(ImperativeConfig.instance.config, "isLocked").mockReturnValueOnce(true);

        await new EditHandler().process(params);

        expect(params.response.console.log).toHaveBeenCalledWith(expect.stringContaining("lockConfig"));
        expect(params.response.console.log).not.toHaveBeenCalledWith(expect.stringContaining("config init"));
    });

    it("should open config file that exists in editor", async () => {
        const handler = new EditHandler();
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        const params = getIHandlerParametersObject();

        await handler.process(params);
        expect(editFileSpy).toHaveBeenCalledWith("fake", undefined);
        expect(params.response.console.error).not.toHaveBeenCalled();
    });

    it("should warn before opening a locked config in the editor", async () => {
        const params = getIHandlerParametersObject();
        jest.spyOn(ImperativeConfig.instance.config, "isLocked").mockReturnValueOnce(true);
        const warning = jest.spyOn(params.response.console, "error");
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(() => {
            expect(warning).toHaveBeenCalledWith(expect.stringContaining("lockConfig"));
        });

        await new EditHandler().process(params);
        expect(editFileSpy).toHaveBeenCalledWith("fake", undefined);
    });

    it("should open config file in a user-supplied editor if the user trusts it", async () => {
        const handler = new EditHandler();
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        const readPromptSpy = jest.spyOn(CliUtils, "readPrompt").mockResolvedValueOnce("y");
        const params = getIHandlerParametersObject();
        params.arguments.editor = "fakeEdit";

        await handler.process(params);
        expect(readPromptSpy).toHaveBeenCalledTimes(1);
        expect(readPromptSpy.mock.calls[0][0]).toContain("fakeEdit");
        expect(editFileSpy).toHaveBeenCalledWith("fake", "fakeEdit");
    });

    it("should re-prompt on invalid input before opening a trusted editor", async () => {
        const handler = new EditHandler();
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        const readPromptSpy = jest.spyOn(CliUtils, "readPrompt").mockResolvedValueOnce("maybe").mockResolvedValueOnce("Y");
        const params = getIHandlerParametersObject();
        params.arguments.editor = "fakeEdit";

        await handler.process(params);
        expect(readPromptSpy).toHaveBeenCalledTimes(2);
        expect(editFileSpy).toHaveBeenCalledWith("fake", "fakeEdit");
    });

    it("should not open config file if the user does not trust the editor", async () => {
        const handler = new EditHandler();
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        jest.spyOn(CliUtils, "readPrompt").mockResolvedValueOnce("n");
        const params = getIHandlerParametersObject();
        params.arguments.editor = "fakeEdit";

        await expect(handler.process(params)).rejects.toThrow("User did not trust the editor");
        expect(editFileSpy).not.toHaveBeenCalled();
    });

    it("should not open config file if no input is provided to the trust prompt", async () => {
        const handler = new EditHandler();
        const editFileSpy = jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        jest.spyOn(CliUtils, "readPrompt").mockResolvedValueOnce(null);
        const params = getIHandlerParametersObject();
        params.arguments.editor = "fakeEdit";

        await expect(handler.process(params)).rejects.toThrow("No input provided");
        expect(editFileSpy).not.toHaveBeenCalled();
    });

    it("should not prompt for trust when no editor is supplied", async () => {
        const handler = new EditHandler();
        jest.spyOn(ProcessUtils, "openInEditor").mockImplementation(jest.fn());
        const readPromptSpy = jest.spyOn(CliUtils, "readPrompt");

        await handler.process(getIHandlerParametersObject());
        expect(readPromptSpy).not.toHaveBeenCalled();
    });
});
