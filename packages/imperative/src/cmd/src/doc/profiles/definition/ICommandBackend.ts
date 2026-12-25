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

/**
 * Marks a command as backend-aware and states what it needs from a backend.
 * @export
 * @interface ICommandBackend
 */
export interface ICommandBackend {
    /**
     * Operations the command needs, in "<api>.<method>" form (for example "mvs.dataSet").
     * @type {string[]}
     */
    operations: string[];
}
