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

import * as fs from "fs";
import * as path from "path";
import * as JSONC from "comment-json";
import * as lodash from "lodash";
import { ImperativeError } from "../../../error";
import { ConfigConstants } from "../ConfigConstants";
import { IConfigLayer } from "../doc/IConfigLayer";
import { ConfigEnvironmentVariables } from "../ConfigEnvironmentVariables";
import { ConfigApi } from "./ConfigApi";
import { IConfig } from "../doc/IConfig";
import { Logger } from "../../../logger";

/**
 * API Class for manipulating config layers.
 */
export class ConfigLayers extends ConfigApi {

    // _______________________________________________________________________
    /**
     * Read a config layer from disk into memory for application use.
     *
     * @param opts The user and global flags that indicate which of the four
     *             config files (aka layers) is to be read.
     */
    public read(opts?: { user: boolean; global: boolean; ignoreErrors?: boolean}) {
        // Attempt to populate the layer
        const layer = opts ? this.mConfig.findLayer(opts.user, opts.global) : this.mConfig.layerActive();
        if (fs.existsSync(layer.path) && this.mConfig.isLayerTrusted(layer)) {
            let fileContents: any;
            try {
                fileContents = fs.readFileSync(layer.path);
            } catch (e) {
                throw new ImperativeError({
                    msg: `An error was encountered while trying to read the file '${layer.path}'.\nError details: ${e.message}`,
                    suppressDump: true
                });
            }
            try {
                // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
                layer.properties = JSONC.parse(fileContents.toString()) as any;
                layer.exists = true;
            } catch (e) {
                const msg = `Error parsing JSON in the file '${layer.path}'.\n` +
                `Please check this configuration file for errors.\nError details: ${e.message}\nLine ${e.line}, Column ${e.column}`;
                if (!opts?.ignoreErrors){
                    throw new ImperativeError({
                        msg:msg,
                        suppressDump: true
                    });
                } else {
                    Logger.getConsoleLogger().error(msg);
                }
            }
            this.mConfig.api.secure.loadCached(opts);
        } else if (layer.exists) {
            layer.properties = {} as any;
            layer.exists = false;
        }

        // Populate any undefined defaults
        layer.properties.profiles = layer.properties.profiles || {};
        layer.properties.defaults = layer.properties.defaults || {};
    }

    // _______________________________________________________________________
    /**
     * Write a config layer to disk.
     *
     * @param opts The user and global flags that indicate which of the four
     *             config files (aka layers) is to be written.
     */
    public write(opts?: { user: boolean; global: boolean }) {
        // TODO: should we prevent a write if there is no vault
        // TODO: specified and there are secure fields??

        // If fields are marked as secure
        const layer = opts ? this.mConfig.findLayer(opts.user, opts.global) : this.mConfig.layerActive();

        // Never overwrite an existing project config file (or a symlink at that path) in an untrusted directory.
        // Creating a new file is still allowed so that a config can be initialized in a new directory.
        if (fs.lstatSync(layer.path, { throwIfNoEntry: false }) != null && !this.mConfig.isLayerTrusted(layer)) {
            throw new ImperativeError({
                msg: `Refusing to write "${layer.path}" because its directory is not trusted.`,
                suppressDump: true
            });
        }

        const layerCloned = this.prepareForWrite(layer);

        // When config is locked, the file on disk already has the same content, so there is nothing to write
        if (this.mConfig.isLocked()) {
            this.assertUnchanged(layer, layerCloned.properties);
            return;
        }

        // Write the layer
        try {
            fs.writeFileSync(layer.path, JSONC.stringify(layerCloned.properties, null, ConfigConstants.INDENT));
        } catch (e) {
            throw new ImperativeError({ msg: `error writing "${layer.path}": ${e.message}` });
        }
        layer.exists = true;
    }

    // _______________________________________________________________________
    /**
     * Throw an error if the `lockConfig` setting is enabled and writing a
     * config layer would change its file on disk. Secure values are stored in
     * the vault rather than the file, so changing them is allowed as long as
     * the list of secure fields does not change.
     *
     * @internal
     * @param opts The user and global flags that indicate which of the four
     *             config files (aka layers) is to be checked.
     */
    public checkLock(opts?: { user: boolean; global: boolean }) {
        if (!this.mConfig.isLocked()) return;
        const layer = opts ? this.mConfig.findLayer(opts.user, opts.global) : this.mConfig.layerActive();
        this.assertUnchanged(layer, this.prepareForWrite(layer).properties);
    }

    /**
     * Clone a layer and convert it to the form that is written to disk.
     * Remove secure values and replace resolved environment variables with their references.
     */
    private prepareForWrite(layer: IConfigLayer): IConfigLayer {
        // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
        const layerCloned = JSONC.parse(JSONC.stringify(layer, null, ConfigConstants.INDENT)) as any;
        // Write environment variable references to disk without changing the resolved values in memory
        if (layerCloned.properties.profiles != null) {
            ConfigEnvironmentVariables.restoreEnvironmentVariablesInConfigLayer(
                layerCloned.properties.profiles, this.mConfig, layer, "profiles"
            );
        }
        // Locked layers are only compared with disk. ConfigSecure.save updates the cache after all checks pass.
        this.mConfig.api.secure.cacheAndPrune(layerCloned, !this.mConfig.isLocked());
        return layerCloned;
    }

    /**
     * Throw an error unless the layer file exists on disk with JSON content
     * equal to the specified properties. Comments and formatting are ignored.
     */
    private assertUnchanged(layer: IConfigLayer, properties: IConfig) {
        let onDisk: any;
        try {
            onDisk = JSONC.parse(fs.readFileSync(layer.path, "utf-8"));
        } catch (err) {
            // A missing file is equivalent to an empty layer, so saving an empty layer is still allowed
            onDisk = err.code === "ENOENT" ? {} : undefined;
        }
        if (onDisk != null && typeof onDisk === "object") {
            // Match the defaults that are populated when a layer is read
            onDisk.profiles = onDisk.profiles || {};
            onDisk.defaults = onDisk.defaults || {};
        }
        // Round trip through JSON to drop comment metadata and undefined values before comparing
        const normalize = (value: unknown) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
        if (!lodash.isEqual(normalize(onDisk), normalize(properties))) {
            throw new ImperativeError({
                msg: `Refusing to write "${layer.path}" because config edits are not allowed by the 'lockConfig' setting. ` +
                    "Only secure values of properties that are already listed as secure can be updated.",
                suppressDump: true
            });
        }
    }

    // _______________________________________________________________________
    /**
     * Select which layer is the currently active layer.
     *
     * @param user True if you want the user layer.
     * @param global True if you want the global layer.
     * @param inDir The directory to which you want to set the file path
     *              for this layer.
     */
    public activate(user: boolean, global: boolean, inDir?: string) {
        this.mConfig.mActive.user = user;
        this.mConfig.mActive.global = global;

        if (inDir != null) {
            const layer = this.mConfig.layerActive();

            // Load config layer if file path has changed
            if (inDir !== path.dirname(layer.path)) {
                layer.path = path.join(inDir, path.basename(layer.path));
                this.read();
            }
        }
    }

    // _______________________________________________________________________
    /**
     * Gets a json object that represents the currently active layer.
     *
     * @returns The json object
     */
    public get(): IConfigLayer {
        // Note: Add indentation to allow comments to be accessed via config.api.layers.get(), otherwise use layerActive()
        // return JSONC.parse(JSONC.stringify(this.mConfig.layerActive(), null, ConfigConstants.INDENT));
        // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
        return JSONC.parse(JSONC.stringify(this.mConfig.layerActive(), null, ConfigConstants.INDENT)) as any;
    }

    // _______________________________________________________________________
    /**
     * Set the the currently active layer to the supplied json object.
     *
     * @param user True if you want the user layer.
     */
    public set(cnfg: IConfig) {
        for (const i in this.mConfig.mLayers) {
            if (this.mConfig.mLayers[i].user === this.mConfig.mActive.user &&
                this.mConfig.mLayers[i].global === this.mConfig.mActive.global) {
                this.mConfig.mLayers[i].properties = cnfg;
                this.mConfig.mLayers[i].properties.defaults = this.mConfig.mLayers[i].properties.defaults || {};
                this.mConfig.mLayers[i].properties.profiles = this.mConfig.mLayers[i].properties.profiles || {};
            }
        }
    }

    // _______________________________________________________________________
    /**
     * Merge properties from the supplied Config object into the active layer.
     * If dryRun is specified, merge is applied to a copy of the layer and returned.
     * If dryRun is not specified, merge is applied directly to the layer and nothing is returned.
     *
     * @param cnfg The Config object to merge.
     * @returns The merged config layer or void
     */
    public merge(cnfg: IConfig, dryRun: boolean = false): void | IConfigLayer {
        let layer: IConfigLayer;
        if (dryRun) {
            // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
            layer = JSONC.parse(JSONC.stringify(this.mConfig.layerActive(), null, ConfigConstants.INDENT)) as any;
        } else {
            layer = this.mConfig.layerActive();
        }

        layer.properties.profiles = lodash.mergeWith(cnfg.profiles, layer.properties.profiles, (obj, src) => {
            if (lodash.isArray(obj) && lodash.isArray(src)) {
                // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
                const temp = JSONC.parse(JSONC.stringify(obj, null, ConfigConstants.INDENT)) as any;
                src.forEach((val, idx) => {
                    if (!temp.includes(val)) {
                        temp.splice(idx, 0, val);
                    }
                });
                return temp;
            }
        });

        layer.properties.defaults = lodash.merge(cnfg.defaults, layer.properties.defaults);

        for (const pluginName of cnfg.plugins || []) {
            if (layer.properties.plugins == null) {
                layer.properties.plugins = [pluginName];
            } else if (!layer.properties.plugins?.includes(pluginName)) {
                layer.properties.plugins.push(pluginName);
            }
        }

        if (cnfg.autoStore != null) {
            layer.properties.autoStore = cnfg.autoStore;
        }

        if (dryRun) { return layer; }
    }

    // _______________________________________________________________________
    /**
     * Finds the highest priority layer where a profile is stored.
     * @param profileName Profile name to search for
     * @returns User and global properties, or undefined if profile does not exist
     */
    public find(profileName: string): { user: boolean, global: boolean } {
        const profilePath = this.mConfig.api.profiles.getProfilePathFromName(profileName);
        for (const layer of this.mConfig.layers) {
            if (lodash.get(layer.properties, profilePath) != null) {
                return layer;
            }
        }
    }
}
