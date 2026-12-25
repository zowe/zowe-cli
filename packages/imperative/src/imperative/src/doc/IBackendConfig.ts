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
 * Registers a backend: an implementation of the standard mainframe operations
 * that backend-aware commands can use in place of the host CLI's own backend.
 * @export
 * @interface IBackendConfig
 */
export interface IBackendConfig {
    /**
     * The profile type that selects this backend. It also serves as the backend's name.
     * @type {string}
     */
    profileType: string;

    /**
     * Absolute path of the module whose default export is the backend's class.
     * It is only loaded when the backend is selected.
     * @type {string}
     */
    module: string;
}
