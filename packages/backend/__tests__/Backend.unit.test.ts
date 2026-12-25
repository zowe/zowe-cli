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

import { ConnectionPropsForSessCfg, IHandlerParameters, ImperativeConfig, Session } from "@zowe/imperative";
import { List } from "@zowe/zos-files-for-zowe-sdk";
import { BackendLoader, IBackendContext, rejectUnsupportedOptions, ZosmfBackend } from "../src";
import { checkDataSet } from "../src/test-helpers";

const dispose = jest.fn();
const dataSet = jest.fn();
class FakeBackend {
    public constructor(context: IBackendContext) {
        this.mvs.name = context.profileName;
    }
    public mvs = {
        name: "",
        dataSet() {
            return dataSet(this.name);
        }
    };
    public dispose = dispose;
}

class EmptyBackend {
    public dispose = dispose;
}

function parameters(operations: string[] = []): IHandlerParameters {
    return { arguments: {}, definition: { profile: { backend: { operations } } } } as IHandlerParameters;
}

describe("BackendLoader", () => {
    const original = ImperativeConfig.instance.loadedConfig;
    beforeEach(() => {
        jest.clearAllMocks();
        jest.doMock("fake-backend", () => ({ default: FakeBackend }), { virtual: true });
        jest.doMock("empty-backend", () => ({ default: EmptyBackend }), { virtual: true });
        ImperativeConfig.instance.loadedConfig = {
            backends: [
                { profileType: "empty", module: "empty-backend" },
                { profileType: "ssh", module: "fake-backend" }
            ]
        };
    });
    afterEach(() => {
        ImperativeConfig.instance.loadedConfig = original;
    });

    it("uses the first entry by default and stubs absent groups and future operations", async () => {
        const backend = await BackendLoader.load(parameters());
        expect(() => backend.mvs.dataSet("*")).toThrow(expect.objectContaining({ errorCode: "BACKEND_OPERATION_NOT_IMPLEMENTED" }));
        expect(() => (backend.jes as any).futureMethod()).toThrow('operation "jes.futureMethod"');
        await backend.dispose();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("returns groups that can be awaited and printed", async () => {
        const backend = await BackendLoader.load(parameters());
        const group = await (async () => backend.mvs)();
        expect(JSON.stringify(group)).toBe("{}");
        expect(() => group.dataSet("*")).toThrow('operation "mvs.dataSet"');
    });

    it("reports when no backend is registered", async () => {
        ImperativeConfig.instance.loadedConfig = {};
        await expect(BackendLoader.load(parameters())).rejects.toThrow(/No backend is available.*\nAvailable backends: none/);
    });

    it("passes the profile name and binds even detached methods to their group", async () => {
        const params = parameters(["mvs.dataSet"]);
        params.backend = { profileType: "ssh", profileName: "remote" };
        const backend = await BackendLoader.load(params);
        const list = backend.mvs.dataSet;
        await list("*");
        expect(dataSet).toHaveBeenCalledWith("remote");
        expect(() => backend.mvs.allMembers("A")).toThrow('operation "mvs.allMembers"');
        await backend.dispose();
    });

    it("validates every operation before executing any, preserving the error across cleanup", async () => {
        const params = parameters(["mvs.dataSet", "mvs.hMigrateDataSet"]);
        params.backend = { profileType: "ssh" };
        dispose.mockRejectedValueOnce(new Error("cleanup"));
        await expect(BackendLoader.load(params)).rejects.toMatchObject({
            errorCode: "BACKEND_OPERATION_NOT_IMPLEMENTED",
            message: 'The "ssh" backend does not implement this command (operation "mvs.hMigrateDataSet").\n' +
                "To run it through another backend, specify a profile of that type with --profile."
        });
        expect(dataSet).not.toHaveBeenCalled();
        expect(dispose).toHaveBeenCalledTimes(1);
    });

    it("reports available types without falling back", async () => {
        const params = parameters();
        params.backend = { profileType: "unknown" };
        await expect(BackendLoader.load(params)).rejects.toMatchObject({
            errorCode: "BACKEND_NOT_AVAILABLE", message: expect.stringContaining("Available backends: empty, ssh")
        });
    });
});

describe("rejectUnsupportedOptions", () => {
    it("ignores tuning and inactive options", () => {
        expect(() => rejectUnsupportedOptions("ssh", "mvs.dataSet", {
            attributes: true, volume: null, start: undefined, flag: false, responseTimeout: 5, tsoAccount: "A", tsoProcedure: "P"
        }, ["attributes"])).not.toThrow();
    });

    it.each([0, "", true])("rejects an unsupported value %p", value => {
        expect(() => rejectUnsupportedOptions("ssh", "mvs.dataSet", { volume: value }, []))
            .toThrow(expect.objectContaining({ errorCode: "BACKEND_OPTION_NOT_SUPPORTED" }));
    });
});

describe("ZosmfBackend", () => {
    afterEach(() => jest.restoreAllMocks());

    it("conforms to the listing contract and authenticates only on first use", async () => {
        const source = { filter: "A.*", rows: [{ dsname: "A.B", lrecl: "80" }, { dsname: "A.C", lrecl: "120" }] };
        const connect = jest.spyOn(ConnectionPropsForSessCfg, "addPropsOrPrompt").mockResolvedValue({ hostname: "fake" });
        const list = jest.spyOn(List, "dataSet").mockImplementation(async (_session, filter, options) => {
            expect(filter).toBe(source.filter);
            const items = source.rows.map(row => options.attributes ? row : { dsname: row.dsname });
            return { success: true, commandResponse: "", apiResponse: { items, returnedRows: items.length } };
        });
        const backend = new ZosmfBackend({ params: parameters() });
        expect(connect).not.toHaveBeenCalled();
        await checkDataSet(backend, source);
        expect(connect).toHaveBeenCalledTimes(1);
        expect(list.mock.calls[0][0]).toBe(list.mock.calls[1][0]);
    });

    it.each([
        ["mvs", "allMembers", ["A.B", { pattern: "M*" }], "allMembers"],
        ["mvs", "resolveAlias", ["A.ALIAS", { responseTimeout: 5 }], "resolveAlias"],
        ["uss", "fileList", ["/u/me", { maxLength: 5 }], "fileList"],
        ["uss", "listFileSystems", [{ fsname: "ZFS" }], "fs"],
        ["uss", "listFileSystems", [{ path: "/u" }], "fsWithPath"]
    ] as const)("%s.%s(%j) uses the session", async (group, operation, args, method) => {
        jest.spyOn(ConnectionPropsForSessCfg, "addPropsOrPrompt").mockResolvedValue({ hostname: "fake" });
        const result = { success: true, commandResponse: "" };
        const list = jest.spyOn(List, method).mockResolvedValue(result);
        const backend = new ZosmfBackend({ params: parameters() }) as any;
        expect(await backend[group][operation](...args)).toBe(result);
        expect(list.mock.calls).toEqual([[expect.any(Session), ...args]]);
    });
});
