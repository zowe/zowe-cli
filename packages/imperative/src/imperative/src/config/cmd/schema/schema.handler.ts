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

import { ICommandHandler, ICommandProfileTypeConfiguration, IHandlerParameters } from "../../../../../cmd";
import { ConfigConstants, ConfigSchema } from "../../../../../config";
import { ImperativeConfig } from "../../../../../utilities";

/**
 * The get command group handler for cli configuration settings.
 */
export default class SchemaHandler implements ICommandHandler {
    /**
     * Process the command and input.
     *
     * @param {IHandlerParameters} params Parameters supplied by yargs
     *
     * @throws {ImperativeError}
     */
    public async process(params: IHandlerParameters): Promise<void> {
        let profileConfigs: ICommandProfileTypeConfiguration[];
        let backendTypes: string[];
        try {
            const { profiles, backends } = ImperativeConfig.instance.loadedConfig;
            profileConfigs = profiles;
            backendTypes = backends?.map(backend => backend.profileType);
        } catch (err) {
            params.response.console.error("Failed to load profile schemas");
            return;
        }
        const schema = ConfigSchema.buildSchema(profileConfigs, backendTypes);
        params.response.data.setObj(schema);
        params.response.console.log(JSON.stringify(schema, null, ConfigConstants.INDENT));
    }
}
