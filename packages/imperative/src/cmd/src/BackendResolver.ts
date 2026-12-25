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
        const named = (name: string) => this.resolveName(name, properties?.profiles, defaultType, types);
        let backend = cli.profile != null ? named(cli.profile) : explicit[0];
        if (!backend) backend = env.profile != null ? named(env.profile) : typed(env)[0];
        if (!backend) {
            if (!types.includes(defaultType)) {
                throw new ImperativeError({
                    errorCode: "BACKEND_NOT_AVAILABLE",
                    msg: `Backend "${defaultType}" is unavailable. Available backend types: ${available}.`
                });
            }
            backend = { profileType: defaultType, profileName: properties?.defaults?.[defaultType] };
        }

        const profile = { ...definition.profile };
        const required = profile.required?.some(type => types.includes(type));
        const other = (type: string) => !types.includes(type);
        if (profile.required) profile.required = profile.required.filter(other);
        if (profile.optional) profile.optional = profile.optional.filter(other);
        if (required) profile.required.unshift(backend.profileType);
        else profile.optional = [backend.profileType, ...profile.optional ?? []];

        const args = { ...env, ...cli };
        if (explicit.length) delete args.profile;
        for (const { profileType, option, camel, keys } of selectors) {
            for (const key of keys) {
                if (profileType !== backend.profileType || args[key] !== backend.profileName) delete args[key];
            }
            if (profileType === backend.profileType && backend.profileName != null) {
                args[option] = backend.profileName;
                args[camel] = backend.profileName;
            }
        }
        return { backend, profile, args };
    }

    /** Look up metadata in the config tree. The profiles API returns flattened property values. */
    private static resolveName(name: string, profiles: Record<string, IConfigProfile>,
        defaultType: string, types: string[]): ISelectedBackend {
        const invalid = (reason: string) => new ImperativeError({
            errorCode: "BACKEND_PROFILE_INVALID",
            msg: `Profile "${name}" ${reason}. Available backend types: ${types.join(", ") || "none"}.`
        });
        let profile: IConfigProfile;
        if (typeof name !== "string" || !name) throw invalid("is invalid");
        for (const segment of name.split(".")) {
            if (!profiles || !Object.prototype.hasOwnProperty.call(profiles, segment)) {
                throw invalid("does not exist");
            }
            profile = profiles[segment];
            profiles = profile.profiles;
        }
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
