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

import { IHandlerParameters } from "@zowe/imperative";
import { ICommandApi, IJesApi, IMvsApi, IUssApi } from "./Apis";

/** Implement only the operations available through this backend. */
export interface IBackend {
    readonly mvs?: Partial<IMvsApi>;
    readonly uss?: Partial<IUssApi>;
    readonly jes?: Partial<IJesApi>;
    readonly command?: Partial<ICommandApi>;
    /** Release resources acquired during this invocation. */
    dispose?(): Promise<void>;
}

/** Command-facing backend with throwing stubs for missing operations. */
export interface IResolvedBackend extends IBackend {
    readonly mvs: IMvsApi;
    readonly uss: IUssApi;
    readonly jes: IJesApi;
    readonly command: ICommandApi;
    dispose(): Promise<void>;
}

/** Input to a backend for a single command invocation. */
export interface IBackendContext {
    /** Includes merged command line, environment and profile arguments. */
    readonly params: IHandlerParameters;
    /** Selected profile, if any. */
    readonly profileName?: string;
}

/** Default export of a backend module. Defer connections until the first operation. */
export type BackendConstructor = new (context: IBackendContext) => IBackend;
