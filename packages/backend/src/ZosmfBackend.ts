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
import { IMvsApi, IUssApi } from "./Apis";

/** z/OSMF operations sharing one lazily authenticated session per invocation. */
export default class ZosmfBackend implements IBackend {
    private session: Promise<Session>;

    public constructor(private readonly context: IBackendContext) {}

    /** Data set operations. */
    public readonly mvs: Pick<IMvsApi, "dataSet" | "allMembers" | "resolveAlias"> = {
        dataSet: async (filter, options) => List.dataSet(await this.getSession(), filter, options),
        allMembers: async (name, options) => List.allMembers(await this.getSession(), name, options),
        resolveAlias: async (alias, options) => List.resolveAlias(await this.getSession(), alias, options)
    };

    /** USS file and file system operations. */
    public readonly uss: Pick<IUssApi, "fileList" | "listFileSystems"> = {
        fileList: async (path, options) => List.fileList(await this.getSession(), path, options),
        listFileSystems: async options => {
            const session = await this.getSession();
            return options.path ? List.fsWithPath(session, options) : List.fs(session, options);
        }
    };

    private getSession(): Promise<Session> {
        this.session ??= this.createSession();
        return this.session;
    }

    private async createSession(): Promise<Session> {
        const { params } = this.context;
        const config = ZosmfSession.createSessCfgFromArgs(params.arguments);
        return new Session(await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(config, params.arguments, { parms: params }));
    }
}
