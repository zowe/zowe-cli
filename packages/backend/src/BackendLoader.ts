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

import { IHandlerParameters, ImperativeConfig, ImperativeError } from "@zowe/imperative";
import { BackendConstructor, IBackend, IResolvedBackend } from "./Backend";
import { BACKEND_NOT_AVAILABLE, BACKEND_OPERATION_NOT_IMPLEMENTED } from "./Errors";

function missing(type: string, operation: string): ImperativeError {
    return new ImperativeError({
        errorCode: BACKEND_OPERATION_NOT_IMPLEMENTED,
        msg: `The "${type}" backend does not implement this command (operation "${operation}").\n` +
            "To run it through another backend, specify a profile of that type with --profile."
    });
}

// Use a separate target so even frozen plug-in groups can expose bound methods.
function resolveGroup<T extends object>(type: string, name: string, group?: Partial<T>): T {
    return new Proxy({} as T, {
        get(_, key) {
            const method = group?.[key as keyof T];
            if (typeof method === "function") {
                return method.bind(group);
            }
            // JavaScript itself looks these up, for example when a group is awaited or printed
            if (typeof key === "symbol" || key === "then" || key === "toJSON") {
                return undefined;
            }
            return () => { throw missing(type, `${name}.${String(key)}`); };
        }
    });
}

/** Loads the backend selected by Imperative for one invocation. */
export class BackendLoader {
    /** Validate all required operations before passing control to the command. The caller owns disposal on success. */
    public static async load(params: IHandlerParameters): Promise<IResolvedBackend> {
        const entries = ImperativeConfig.instance.loadedConfig?.backends ?? [];
        const type = params.backend?.profileType ?? entries[0]?.profileType;
        const entry = entries.find(candidate => candidate.profileType === type);
        if (!entry) {
            throw new ImperativeError({
                errorCode: BACKEND_NOT_AVAILABLE,
                msg: (type == null ? "No backend is available.\n" : `No installed plug-in provides the "${type}" backend.\n`) +
                    `Available backends: ${entries.map(candidate => candidate.profileType).join(", ") || "none"}`
            });
        }

        let backend: IBackend;
        try {
            const Backend: BackendConstructor = require(entry.module).default;
            backend = new Backend({ params, profileName: params.backend?.profileName });
        } catch (error) {
            throw new ImperativeError({
                errorCode: BACKEND_NOT_AVAILABLE,
                msg: `Could not load the "${type}" backend: ${error.message}`,
                causeErrors: error
            });
        }

        try {
            for (const operation of params.definition?.profile?.backend?.operations ?? []) {
                const [group, method, extra] = operation.split(".");
                const api = backend[group as keyof IBackend];
                if (extra !== undefined || !api || typeof Reflect.get(api, method) !== "function") {
                    throw missing(type, operation);
                }
            }
            return {
                mvs: resolveGroup(type, "mvs", backend.mvs),
                uss: resolveGroup(type, "uss", backend.uss),
                jes: resolveGroup(type, "jes", backend.jes),
                command: resolveGroup(type, "command", backend.command),
                dispose: async () => backend.dispose?.()
            };
        } catch (error) {
            try {
                await backend.dispose?.();
            } catch {
                // Preserve the validation failure.
            }
            throw error;
        }
    }
}
