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
 * Handler to resolve a data set alias
 * @export
 */
export default class AliasHandler extends BackendBaseHandler {
    public async processWithBackend(commandParameters: IHandlerParameters, backend: IResolvedBackend): Promise<IZosFilesResponse> {
        const response = await backend.mvs.resolveAlias(commandParameters.arguments.aliasName, {
            responseTimeout: commandParameters.arguments.responseTimeout,
            tsoAccount: commandParameters.arguments.tsoAccount,
            tsoProcedure: commandParameters.arguments.tsoProcedure,
        });

        return response;
    }
}
