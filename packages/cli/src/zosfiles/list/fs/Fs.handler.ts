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

import { IResolvedBackend } from "@zowe/backend-for-zowe-sdk";
import { IHandlerParameters } from "@zowe/imperative";
import { IZosFilesResponse } from "@zowe/zos-files-for-zowe-sdk";
import { BackendBaseHandler } from "../../BackendBase.handler";

/**
 * Handler to list a data sets
 * @export
 */
export default class FsHandler extends BackendBaseHandler {
    public async processWithBackend(commandParameters: IHandlerParameters, backend: IResolvedBackend): Promise<IZosFilesResponse> {
        let response;
        if (commandParameters.arguments.path) {
            response = await backend.uss.listFileSystems({
                path: commandParameters.arguments.path,
                fsname: null,
                maxLength: commandParameters.arguments.maxLength,
                responseTimeout: commandParameters.arguments.responseTimeout,
                tsoAccount: commandParameters.arguments.tsoAccount,
                tsoProcedure: commandParameters.arguments.tsoProcedure,
            });
        }
        else {
            response = await backend.uss.listFileSystems({
                path: null,
                fsname: commandParameters.arguments.fsname,
                maxLength: commandParameters.arguments.maxLength,
                responseTimeout: commandParameters.arguments.responseTimeout,
                tsoAccount: commandParameters.arguments.tsoAccount,
                tsoProcedure: commandParameters.arguments.tsoProcedure,
            });
        }

        commandParameters.response.data.setObj(response);
        commandParameters.response.format.output({
            fields: ["name", "mountpoint"],
            output: response.apiResponse.items,
            format: "table"
        });

        return response;
    }
}
