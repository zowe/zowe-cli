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
import { IHandlerParameters, TextUtils } from "@zowe/imperative";
import { IZosFilesResponse } from "@zowe/zos-files-for-zowe-sdk";
import { BackendBaseHandler } from "../../BackendBase.handler";

/**
 * Handler to list a data set members
 * @export
 */
export default class AllMembersHandler extends BackendBaseHandler {
    public async processWithBackend(commandParameters: IHandlerParameters, backend: IResolvedBackend): Promise<IZosFilesResponse> {
        const response = await backend.mvs.allMembers(commandParameters.arguments.dataSetName, {
            volume: commandParameters.arguments.volumeSerial,
            attributes: commandParameters.arguments.attributes,
            maxLength: commandParameters.arguments.maxLength,
            pattern: commandParameters.arguments.pattern,
            responseTimeout: commandParameters.arguments.responseTimeout,
            tsoAccount: commandParameters.arguments.tsoAccount,
            tsoProcedure: commandParameters.arguments.tsoProcedure,
        });
        const invalidMemberCount = response.apiResponse.returnedRows - response.apiResponse.items.length;
        if (invalidMemberCount > 0) {
            const invalidMemberMsg = `${invalidMemberCount} members failed to load due to invalid name errors`;
            response.apiResponse.items.push(commandParameters.arguments.attributes ?
                invalidMemberMsg : { member: TextUtils.chalk.gray("... " + invalidMemberMsg) });
        }

        if (commandParameters.arguments.attributes && response.apiResponse.items.length > 0) {
            commandParameters.response.console.log(TextUtils.prettyJson(response.apiResponse.items));
        } else {
            const memberList = response.apiResponse.items.map((mem: any) => mem.member);
            commandParameters.response.console.log(memberList.join("\n"));
        }

        if (invalidMemberCount > 0) {
            response.apiResponse.items.pop();
        }

        return response;
    }
}
