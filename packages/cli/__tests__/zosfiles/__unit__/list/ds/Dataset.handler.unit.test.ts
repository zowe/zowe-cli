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

import { ImperativeConfig } from "@zowe/imperative";
import { DataSetDefinition } from "../../../../../src/zosfiles/list/ds/DataSet.definition";
import { List } from "@zowe/zos-files-for-zowe-sdk";
import { UNIT_TEST_ZOSMF_PROF_OPTS } from "../../../../../../../__tests__/__src__/TestConstants";
import { registerZosmfBackend } from "../../../../__src__/mocks/ZosmfBackend";

registerZosmfBackend();

describe("List Dataset handler", () => {
    describe("process method", () => {
        it("should list a data set if requested", async () => {
            ImperativeConfig.instance.loadedConfig = require("../../../../../src/imperative");
            // Require the handler and create a new instance
            const handlerReq = require("../../../../../src/zosfiles/list/ds/DataSet.handler");
            const handler = new handlerReq.default();
            const dataSetName = "testing";

            // Vars populated by the mocked function
            let apiMessage = "";
            let jsonObj;
            let logMessage = "";
            let fakeSession = null;

            // Mock the data set listing
            List.dataSet = jest.fn(async (session) => {
                fakeSession = session;
                return {
                    success: true,
                    commandResponse: "listed",
                    apiResponse: {
                        items: ["test-items"]
                    }
                };
            });

            // Invoke the handler with a full set of mocked arguments and response functions
            await handler.process({
                backend: { profileType: "zosmf" },
                definition: DataSetDefinition,
                arguments: {
                    $0: "fake",
                    _: ["fake"],
                    dataSetName,
                    ...UNIT_TEST_ZOSMF_PROF_OPTS
                },
                response: {
                    data: {
                        setMessage: jest.fn((setMsgArgs) => {
                            apiMessage = setMsgArgs;
                        }),
                        setObj: jest.fn((setObjArgs) => {
                            jsonObj = setObjArgs;
                        })
                    },
                    console: {
                        log: jest.fn((logArgs) => {
                            logMessage += "\n" + logArgs;
                        })
                    },
                    progress: {
                        startBar: jest.fn((_parms) => {
                            // do nothing
                        }),
                        endBar: jest.fn(() => {
                            // do nothing
                        })
                    }
                }
            } as any);

            expect(List.dataSet).toHaveBeenCalledTimes(1);
            expect(List.dataSet).toHaveBeenCalledWith(fakeSession, dataSetName, {});
            expect(jsonObj).toMatchSnapshot();
            expect(apiMessage).toMatchSnapshot();
            expect(logMessage).toMatchSnapshot();
        });
    });
});
