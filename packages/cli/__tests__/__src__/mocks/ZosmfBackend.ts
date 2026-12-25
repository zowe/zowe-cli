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

import { IResolvedBackend, ZosmfBackend } from "@zowe/backend-for-zowe-sdk";
import { AbstractSession, IHandlerParameters, ImperativeConfig } from "@zowe/imperative";

/** Registration of the z/OSMF backend, as declared by Zowe CLI. */
export const ZOSMF_BACKENDS = [
    { profileType: "zosmf", module: require.resolve("@zowe/backend-for-zowe-sdk/lib/ZosmfBackend") }
];

/** Register the z/OSMF backend so that calls to a handler's `process` method can load it. */
export function registerZosmfBackend(): void {
    ImperativeConfig.instance.loadedConfig = {
        ...ImperativeConfig.instance.loadedConfig,
        backends: ZOSMF_BACKENDS
    };
}

/** Create a z/OSMF backend that uses the given session instead of building one from command arguments. */
export function zosmfBackendWithSession(session: unknown): IResolvedBackend {
    const backend = new ZosmfBackend({ params: { arguments: {} } as IHandlerParameters });
    (backend as unknown as { session: Promise<AbstractSession> }).session = Promise.resolve(session as AbstractSession);
    return backend as unknown as IResolvedBackend;
}
