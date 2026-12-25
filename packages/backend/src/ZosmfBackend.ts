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

import { ConnectionPropsForSessCfg, ISession, Session } from "@zowe/imperative";
import { List } from "@zowe/zos-files-for-zowe-sdk";
import { ZosmfSession } from "@zowe/zosmf-for-zowe-sdk";
import { IBackend, IBackendContext } from "./Backend";
import { IMvsApi } from "./Apis";

/** z/OSMF operations sharing one lazily authenticated session per invocation. */
export default class ZosmfBackend implements IBackend {
    private session: Promise<Session>;

    public constructor(private readonly context: IBackendContext) {}

    /** List data sets matching the supplied filter. */
    public readonly mvs: Pick<IMvsApi, "dataSet"> = {
        dataSet: async (filter, options) => {
            this.session ??= this.createSession();
            return List.dataSet(await this.session, filter, options);
        }
    };

    private async createSession(): Promise<Session> {
        const { params } = this.context;
        const config = ZosmfSession.createSessCfgFromArgs(params.arguments);
        return new Session(await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(config, params.arguments, { parms: params }));
    }
}
