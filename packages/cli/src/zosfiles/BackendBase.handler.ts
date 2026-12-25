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

import { BackendLoader, IResolvedBackend } from "@zowe/backend-for-zowe-sdk";
import { ICommandHandler, IHandlerParameters, Logger } from "@zowe/imperative";
import { IZosFilesResponse } from "@zowe/zos-files-for-zowe-sdk";
import { processFilesCommand } from "./ZosFilesBase.handler";

/** Runs a zos-files command with the selected backend for one invocation. */
export abstract class BackendBaseHandler implements ICommandHandler {
    /** Release resources even when formatting or processing the result fails. */
    public async process(params: IHandlerParameters): Promise<void> {
        let backend: IResolvedBackend;
        try {
            await processFilesCommand(params, async () => {
                backend = await BackendLoader.load(params);
                return this.processWithBackend(params, backend);
            });
        } catch (error) {
            try {
                await backend?.dispose();
            } catch {
                // Preserve the command error.
            }
            throw error;
        }
        try {
            await backend?.dispose();
        } catch (error) {
            // The command already succeeded and printed its output, so a cleanup problem must not fail it.
            Logger.getAppLogger().warn(`Failed to release the backend: ${error.message}`);
        }
    }

    /** Execute the command after the loader checks all required operations. */
    public abstract processWithBackend(params: IHandlerParameters, backend: IResolvedBackend): Promise<IZosFilesResponse>;
}
