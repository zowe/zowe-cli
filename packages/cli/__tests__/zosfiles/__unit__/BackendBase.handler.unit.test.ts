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

import { IHandlerParameters, ImperativeConfig, ImperativeError, TextUtils } from "@zowe/imperative";
import { DataSetDefinition } from "../../../src/zosfiles/list/ds/DataSet.definition";
import DataSetHandler from "../../../src/zosfiles/list/ds/DataSet.handler";

describe("BackendBaseHandler", () => {
    const original = ImperativeConfig.instance.loadedConfig;
    const dataSet = jest.fn();
    const dispose = jest.fn();
    const handler = new DataSetHandler();
    let params: IHandlerParameters;

    beforeEach(() => {
        jest.resetAllMocks();
        jest.doMock("alternate", () => ({
            default: class {
                public mvs = { dataSet };
                public dispose = dispose;
            }
        }), { virtual: true });
        ImperativeConfig.instance.loadedConfig = {
            backends: [{ profileType: "alternate", module: "alternate" }]
        };
        params = {
            backend: { profileType: "alternate" },
            definition: DataSetDefinition,
            arguments: { dataSetName: "A.*", volumeSerial: "VOL", maxLength: 2, start: "A.B" },
            response: {
                data: { setObj: jest.fn() },
                progress: { endBar: jest.fn() },
                console: { log: jest.fn() }
            }
        } as unknown as IHandlerParameters;
    });

    afterEach(() => {
        ImperativeConfig.instance.loadedConfig = original;
    });

    it.each([true, false])("formats the selected backend's listing with attributes %p", async attributes => {
        params.arguments.attributes = attributes;
        const items = [{ dsname: "A.B" }, { dsname: "A.C" }];
        const result = { success: true, apiResponse: { items }, commandResponse: "done" };
        dataSet.mockResolvedValue(result);
        await handler.process(params);
        expect(dataSet).toHaveBeenCalledWith("A.*", { attributes, volume: "VOL", maxLength: 2, start: "A.B" });
        expect(params.response.console.log).toHaveBeenNthCalledWith(1, attributes ? TextUtils.prettyJson(items) : "A.B\nA.C");
        expect(params.response.console.log).toHaveBeenNthCalledWith(2, "done");
        expect(params.response.data.setObj).toHaveBeenCalledWith(result);
        expect(params.response.progress.endBar).toHaveBeenCalled();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("handles a 404 by code and disposes", async () => {
        params.arguments.ignoreNotFound = true;
        dataSet.mockRejectedValue({ errorCode: "404" });
        await handler.process(params);
        expect(params.response.data.setObj).toHaveBeenCalledWith({ success: true });
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("preserves the operation error if cleanup fails", async () => {
        const error = new ImperativeError({ msg: "failed", errorCode: "412" });
        params.arguments.ignoreNotFound = true;
        dataSet.mockRejectedValue(error);
        dispose.mockRejectedValue(new Error("cleanup"));
        await expect(handler.process(params)).rejects.toBe(error);
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("keeps the error code of a backend error that is not an ImperativeError", async () => {
        const error = Object.assign(new Error("changed"), { errorCode: "412" });
        dataSet.mockRejectedValue(error);
        const failure = await handler.process(params).catch(err => err);
        expect(failure).toBeInstanceOf(ImperativeError);
        expect(failure).toMatchObject({ message: "changed", errorCode: "412", causeErrors: error });
    });

    it("succeeds if only cleanup fails", async () => {
        dataSet.mockResolvedValue({ success: true, apiResponse: { items: [] }, commandResponse: "done" });
        dispose.mockRejectedValue(new Error("cleanup"));
        await expect(handler.process(params)).resolves.toBeUndefined();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("sets the JSON result before reporting an unsuccessful response", async () => {
        const result = { success: false, apiResponse: { items: [] as { dsname: string }[] }, commandResponse: "failed", errorMessage: "reason" };
        dataSet.mockResolvedValue(result);
        dispose.mockRejectedValue(new Error("cleanup"));
        await expect(handler.process(params)).rejects.toThrow("reason");
        expect(params.response.data.setObj).toHaveBeenCalledWith(result);
        expect(dispose).toHaveBeenCalledTimes(1);
    });
});
