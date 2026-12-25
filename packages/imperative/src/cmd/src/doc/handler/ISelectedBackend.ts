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
 * The backend and profile that were selected for one invocation of a backend-aware command.
 * @export
 * @interface ISelectedBackend
 */
export interface ISelectedBackend {
    /**
     * Profile type of the selected backend.
     * @type {string}
     */
    profileType: string;

    /**
     * Name of the profile that supplied connection properties, if there was one.
     * @type {string}
     */
    profileName?: string;
}
