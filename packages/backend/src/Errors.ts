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

import { ImperativeError } from "@zowe/imperative";

/** The selected backend is unavailable. */
export const BACKEND_NOT_AVAILABLE = "BACKEND_NOT_AVAILABLE";
/** A required operation is missing. */
export const BACKEND_OPERATION_NOT_IMPLEMENTED = "BACKEND_OPERATION_NOT_IMPLEMENTED";
/** The backend cannot honor an option. */
export const BACKEND_OPTION_NOT_SUPPORTED = "BACKEND_OPTION_NOT_SUPPORTED";
/** The requested profile cannot select a backend. */
export const BACKEND_PROFILE_INVALID = "BACKEND_PROFILE_INVALID";
/** The requested resource does not exist. */
export const NOT_FOUND = "404";
/** The resource has changed since the supplied etag was read. */
export const ETAG_MISMATCH = "412";

const tuningOptions = ["responseTimeout", "tsoAccount", "tsoProcedure"];

/** Reject active options that would change operation semantics if silently ignored. */
export function rejectUnsupportedOptions(backendType: string, operation: string, options: object, supported: readonly string[]): void {
    for (const [name, value] of Object.entries(options ?? {})) {
        if (value != null && value !== false && !tuningOptions.includes(name) && !supported.includes(name)) {
            throw new ImperativeError({
                errorCode: BACKEND_OPTION_NOT_SUPPORTED,
                msg: `The "${backendType}" backend does not support option "${name}" for operation "${operation}".`
            });
        }
    }
}
