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

import { IConfigVault } from "./IConfigVault";
import { TrustPromptFn } from "../TrustedConfigManager";

export interface IConfigOpts {
    /**
     * Continue command execution despite config errors because version or help flag present
     */
    ignoreErrors?: boolean;

    /**
     * Directory where global config files are located. Defaults to `~/.appName`.
     */
    homeDir?: string;

    /**
     * Directory where project config files are located. Defaults to working directory.
     * Trust checks apply to this directory and any parent directories searched.
     * Specify `false` to disable loading of project config files.
     */
    projectDir?: string | false;

    /**
     * Vault object with methods for loading and saving secure credentials
     */
    vault?: IConfigVault;

    /**
     * Do not attempt to load the config, meant for when the config is broken
     */
    noLoad?: boolean;

    /**
     * Callback to ask whether an unrecognized directory containing a project config
     * file should be trusted. May return a boolean or a promise of a boolean.
     * Accepted directories are saved in the CLI home settings for future loads.
     * If omitted, such directories are skipped. A directory containing both a team
     * and user config is prompted for only once per load.
     */
    trustPromptFn?: TrustPromptFn;

    /**
     * Block edits to config files. When true, saving config throws an error if
     * any config file on disk would change. Secure values stored in the vault
     * can still be updated if the property is already listed as secure.
     * Applications usually load this value from the `lockConfig` app setting.
     */
    lockConfig?: boolean;
}
