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

import { ICommandHandler } from "../../src/doc/handler/ICommandHandler";
import { IHandlerParameters } from "../../src/doc/handler/IHandlerParameters";
import { IImperativeError, ImperativeError } from "../../../error";

export const ERROR_WITH_CONTROL_CHARS: IImperativeError = {
    msg: "\u001b[31mHandler\u001b[39m threw\u0007 an\u009b2J imperative\u0000 error!",
    causeErrors: '{"json\\u001b[1ACause": "causeErrors\\u001b]0;title\\u0007 are a\\u0008 JSON\\u009d object"}',
    additionalDetails: "More\u001b[H\u001b[2K details!\u007f"
};

export default class TestCmdHandler implements ICommandHandler {
    public process(commandParameters: IHandlerParameters): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            if (commandParameters.arguments.throwErrorWithTab) {
                throw new ImperativeError({
                    msg: `\tTab!\tTab again!\nLine should not be indented`,
                    additionalDetails: "More details!"
                });
            }
            if (commandParameters.arguments.throwImperative) {
                throw new ImperativeError({
                    msg: `Handler threw an imperative error!`,
                    causeErrors: '{"jsonCause": "causeErrors are a JSON object"}',
                    additionalDetails: "More details!"
                });
            }
            if (commandParameters.arguments.throwImpWithControlChars) {
                throw new ImperativeError({ ...ERROR_WITH_CONTROL_CHARS });
            }
            if (commandParameters.arguments.throwImpStringCauseWithControlChars) {
                throw new ImperativeError({
                    msg: "Handler threw an imperative error!",
                    causeErrors: "causeErrors are\u001b[1A\u001b[2K just\u000c contained\r\n in a\tstring"
                });
            }
            if (commandParameters.arguments.throwErrorWithControlChars) {
                throw new Error("Fail\u001b[2J with\u0007 Error");
            }
            if (commandParameters.arguments.throwImpStringCause) {
                throw new ImperativeError({
                    msg: `Handler threw an imperative error!`,
                    causeErrors: "causeErrors are just contained in a string",
                    additionalDetails: "More details!"
                });
            }
            if (commandParameters.arguments.throwError) {
                if ( commandParameters.arguments.this.doesnt.exist) {
                    resolve();
                }
            }

            if (commandParameters.arguments.rejectWithMessage) {
                reject("Rejected with a message");
            } else if (commandParameters.arguments.rejectWithControlChars) {
                reject("Rejected\u001b[2J with\u0007 a message");
            } else if (commandParameters.arguments.rejectWithNothing) {
                reject();
            } else if (commandParameters.arguments.throwObject) {
                throw {
                    weird: "error"
                };
            } else {
                resolve();
            }
        });
    }
}
