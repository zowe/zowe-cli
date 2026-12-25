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

import { Config } from "../../config/src/Config";
import { IConfigProfile } from "../../config/src/doc/IConfigProfile";
import { ImperativeError } from "../../error";
import { IBackendConfig } from "../../imperative/src/doc/IBackendConfig";
import { ProfileUtils } from "../../profiles/src/utils/ProfileUtils";
import { CliUtils } from "../../utilities/src/CliUtils";
import { ICommandArguments } from "./doc/args/ICommandArguments";
import { ISelectedBackend } from "./doc/handler/ISelectedBackend";
import { ICommandDefinition } from "./doc/ICommandDefinition";
import { ICommandProfile } from "./doc/profiles/definition/ICommandProfile";

/** Selects one backend and adapts its profile for the existing command option loaders. */
export class BackendResolver {
    /**
     * Resolve selectors before merging argument sources, preserving command-line precedence.
     * Returns invocation-local copies of the profile specification and merged arguments.
     */
    public static resolve(definition: ICommandDefinition, cli: ICommandArguments, env: Partial<ICommandArguments>,
        config: Config, backends: IBackendConfig[] = []): {
            backend: ISelectedBackend;
            profile: ICommandProfile;
            args: ICommandArguments;
        } {
        const types = [...new Set(backends.map(entry => entry.profileType))];
        const properties = config?.exists === false ? undefined : config?.properties;
        const defaultType = properties?.defaultBackend ?? types[0];
        const selectors = types.map(profileType => {
            const [option, alias] = ProfileUtils.getProfileOptionAndAlias(profileType);
            const camel = CliUtils.getOptionFormat(option).camelCase;
            const keys = [option, camel, alias, CliUtils.getOptionFormat(alias).camelCase];
            return { profileType, option, camel, keys };
        });
        const typed = (source: Partial<ICommandArguments>) => selectors.flatMap(({ profileType, keys }) => {
            const key = keys.find(k => source[k] != null);
            return key ? [{ profileType, profileName: source[key] }] : [];
        });
        const explicit = typed(cli);
        if (explicit.length > 1 || cli.profile != null && explicit.length) {
            throw new ImperativeError({
                errorCode: "BACKEND_PROFILE_INVALID",
                msg: "Specify only one backend profile option: " +
                    [cli.profile != null && "--profile", ...explicit.map(item => "--" + item.profileType + "-profile")].filter(Boolean).join(", ")
            });
        }

        const available = types.join(", ") || "none";
        const profiles = properties?.profiles;
        const named = (name: string) => this.resolveName(name, profiles, defaultType, types);
        let backend = cli.profile != null ? named(cli.profile) : explicit[0];
        // An empty environment variable is treated as unset
        if (!backend) backend = env.profile ? named(env.profile) : this.selectFromEnv(typed(env), defaultType);
        const isDefault = !backend;
        if (isDefault) {
            if (!types.includes(defaultType)) {
                throw new ImperativeError({
                    errorCode: "BACKEND_NOT_AVAILABLE",
                    msg: (defaultType == null ? "No backend is available." : `Backend "${defaultType}" is unavailable.`) +
                        ` Available backend types: ${available}. ` +
                        `Install a plug-in that provides the backend, or change "defaultBackend" in your Zowe client configuration.`
                });
            }
            const name = properties?.defaults?.[defaultType];
            backend = { profileType: defaultType, ...this.findProfile(name, profiles) && { profileName: name } };
        } else {
            backend = { ...backend, profileName: this.addTypePrefix(backend, profiles) };
        }

        const profile = { ...definition.profile };
        const required = profile.required?.some(type => types.includes(type));
        const other = (type: string) => !types.includes(type);
        if (profile.required) profile.required = profile.required.filter(other);
        if (profile.optional) profile.optional = profile.optional.filter(other);
        if (required) profile.required.unshift(backend.profileType);
        else profile.optional = [backend.profileType, ...profile.optional ?? []];

        const args = { ...env, ...cli };
        if (explicit.length || !args.profile) delete args.profile;
        for (const { profileType, option, camel, keys } of selectors) {
            for (const key of keys) {
                if (profileType !== backend.profileType || args[key] !== backend.profileName) delete args[key];
            }
            // As on other commands, a profile from the config defaults is not presented as an argument
            if (profileType === backend.profileType && !isDefault) {
                args[option] = backend.profileName;
                args[camel] = backend.profileName;
            }
        }
        return { backend, profile, args };
    }

    /** Choose between typed environment variables, which can be set for several backends at once. */
    private static selectFromEnv(candidates: ISelectedBackend[], defaultType: string): ISelectedBackend {
        const preferred = candidates.find(item => item.profileType === defaultType);
        if (!preferred && candidates.length > 1) {
            throw new ImperativeError({
                errorCode: "BACKEND_PROFILE_INVALID",
                msg: "Environment variables select profiles for several backends: " +
                    `${candidates.map(item => item.profileType).join(", ")}. Use --profile to select one.`
            });
        }
        return preferred ?? candidates[0];
    }

    /** Find a profile by its dotted name, ignoring inherited object properties. */
    private static findProfile(name: string, profiles: Record<string, IConfigProfile>): IConfigProfile {
        if (typeof name !== "string" || !name) return undefined;
        let profile: IConfigProfile;
        for (const segment of name.split(".")) {
            if (!profiles || !Object.prototype.hasOwnProperty.call(profiles, segment)) return undefined;
            profile = profiles[segment];
            profiles = profile.profiles;
        }
        return profile;
    }

    /** Typed options accept a name without its "<type>_" prefix. Return the name of the profile that will be loaded. */
    private static addTypePrefix({ profileType, profileName }: ISelectedBackend, profiles: Record<string, IConfigProfile>): string {
        const prefix = profileType + "_";
        return !this.findProfile(profileName, profiles) && !String(profileName).startsWith(prefix) &&
            this.findProfile(prefix + profileName, profiles) ? prefix + profileName : profileName;
    }

    /** Look up metadata in the config tree. The profiles API returns flattened property values. */
    private static resolveName(name: string, profiles: Record<string, IConfigProfile>,
        defaultType: string, types: string[]): ISelectedBackend {
        const invalid = (reason: string) => new ImperativeError({
            errorCode: "BACKEND_PROFILE_INVALID",
            msg: `Profile "${name}" ${reason}. Available backend types: ${types.join(", ") || "none"}.`
        });
        if (typeof name !== "string" || !name) throw invalid("is invalid");
        const profile = this.findProfile(name, profiles);
        if (!profile) throw invalid("does not exist");
        if (profile.type != null) {
            if (!types.includes(profile.type)) throw invalid(`has unsupported type "${profile.type}"`);
            return { profileType: profile.type, profileName: name };
        }
        const children = Object.entries(profile.profiles ?? {});
        const matches = children.filter(([, child]) => child.type === defaultType && types.includes(child.type));
        if (matches.length !== 1) {
            const candidates = children.map(([child]) => `${name}.${child}`).join(", ") || "none";
            throw invalid(`must have exactly one direct child of type "${defaultType}". Candidates: ${candidates}`);
        }
        return { profileType: defaultType, profileName: `${name}.${matches[0][0]}` };
    }
}
