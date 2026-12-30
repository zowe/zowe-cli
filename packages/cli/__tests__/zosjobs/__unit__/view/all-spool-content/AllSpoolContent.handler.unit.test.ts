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

jest.mock("@zowe/zos-jobs-for-zowe-sdk");
import { IHandlerParameters, ImperativeError, STRIP_CONTROL_CHARACTERS } from "@zowe/imperative";
import { GetJobs } from "@zowe/zos-jobs-for-zowe-sdk";
import { GetJobsData } from "../../../__resources__/GetJobsData";
import { AllSpoolContentDefinition } from "../../../../../src/zosjobs/view/all-spool-content/AllSpoolContent.definition";
import * as fs from "fs";
import { UNIT_TEST_ZOSMF_PROF_OPTS } from "../../../../../../../__tests__/__src__/TestConstants";
import { mockHandlerParameters } from "@zowe/cli-test-utils";
import * as AllSpoolContentHandler from "../../../../../src/zosjobs/view/all-spool-content/AllSpoolContent.handler";

// Disable coloring for the snapshots
process.env.FORCE_COLOR = "0";
const TEST_RESOURCES_DIR = __dirname + "/../../../__resources__";

const DEFAULT_PARAMETERS: IHandlerParameters = mockHandlerParameters({
    arguments: UNIT_TEST_ZOSMF_PROF_OPTS,
    positionals: ["zos-jobs", "view", "spool-file-by-id"],
    definition: AllSpoolContentDefinition
});

describe("zos-jobs view all-spool-content handler", () => {

    afterEach(() => {
        jest.resetAllMocks();
        DEFAULT_PARAMETERS.arguments.encoding = undefined; // Why is this needed? Where are things being set???
        DEFAULT_PARAMETERS.arguments.maxResponseBytes = undefined;
    });

    it("should be able to get the content of a spool file", async () => {
        const spoolContent = fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt");
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_SPOOL_FILES;
        });
        GetJobs.getSpoolContent = jest.fn(async (_session, _spoolFile) => {
            return spoolContent.toString();
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolFilesForJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContent).toHaveBeenCalledTimes(GetJobsData.SAMPLE_SPOOL_FILES.length);
        const lastSpoolFile = GetJobsData.SAMPLE_SPOOL_FILES[GetJobsData.SAMPLE_SPOOL_FILES.length - 1];
        expect(GetJobs.getSpoolContent).toHaveBeenLastCalledWith(jobSession, lastSpoolFile, undefined,
            { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
    });

    it("should be able to get the content of a spool file with encoding", async () => {
        const spoolContent = fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt");
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_SPOOL_FILES;
        });
        GetJobs.getSpoolContent = jest.fn(async (_session, _spoolFile) => {
            return spoolContent.toString();
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        params.arguments.encoding = "IBM-037";
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolFilesForJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContent).toHaveBeenCalledTimes(GetJobsData.SAMPLE_SPOOL_FILES.length);
        const lastSpoolFile = GetJobsData.SAMPLE_SPOOL_FILES[GetJobsData.SAMPLE_SPOOL_FILES.length - 1];
        expect(GetJobs.getSpoolContent).toHaveBeenLastCalledWith(jobSession, lastSpoolFile, "IBM-037",
            { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
    });

    it("should pass --max-response-bytes as the limits for each spool file", async () => {
        const spoolContent = fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt");
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_SPOOL_FILES;
        });
        GetJobs.getSpoolContent = jest.fn(async (_session, _spoolFile) => {
            return spoolContent.toString();
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        params.arguments.maxResponseBytes = 1000000000;
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getSpoolContent).toHaveBeenCalledTimes(GetJobsData.SAMPLE_SPOOL_FILES.length);
        for (const spoolFile of GetJobsData.SAMPLE_SPOOL_FILES) {
            expect(GetJobs.getSpoolContent).toHaveBeenCalledWith(jobSession, spoolFile, undefined,
                { maxBufferedResponseBytes: 1000000000, maxDecompressedResponseBytes: 1000000000 });
        }
    });

    it("should be able to get the content of a spool file with procstep", async () => {
        const spoolContent = fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt");
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_SPOOL_FILES_WITH_PROCSTEP;
        });
        GetJobs.getSpoolContent = jest.fn(async (_session, _spoolFile) => {
            return spoolContent.toString();
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolFilesForJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContent).toHaveBeenCalledTimes(GetJobsData.SAMPLE_SPOOL_FILES_WITH_PROCSTEP.length);
        const lastSpoolFile = GetJobsData.SAMPLE_SPOOL_FILES_WITH_PROCSTEP[GetJobsData.SAMPLE_SPOOL_FILES_WITH_PROCSTEP.length - 1];
        expect(GetJobs.getSpoolContent).toHaveBeenLastCalledWith(jobSession, lastSpoolFile, undefined,
            { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
    });

    it("should flag spool file details and content for control character removal", async () => {
        const spoolFile = {
            ...GetJobsData.SAMPLE_SPOOL_FILES[0],
            ddname: "JES\u001b[2JMSGLG",
            stepname: "JES2\u0007",
            procstep: "PROC\u009b1A1"
        };
        const spoolContent = "LINE\u001b]0;title\u0007 ONE\r\n\tLINE\u0000 TWO\u001b[1A\u001b[2K\n";
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return [spoolFile];
        });
        GetJobs.getSpoolContent = jest.fn(async (_session, _spoolFile) => {
            return spoolContent;
        });
        const params = mockHandlerParameters({
            arguments: { ...UNIT_TEST_ZOSMF_PROF_OPTS, jobid: "JOB65536" },
            positionals: ["zos-jobs", "view", "all-spool-content"],
            definition: AllSpoolContentDefinition
        });
        params.response.console.log = jest.fn();
        params.response.data.setObj = jest.fn();
        const handler = new AllSpoolContentHandler.default();
        await handler.process(params);
        expect(params.response.console.log).toHaveBeenCalledTimes(2);
        expect(params.response.console.log).toHaveBeenNthCalledWith(1, "Spool file: %s (ID #%d, Step: %s, ProcStep: %s)",
            spoolFile.ddname, spoolFile.id, spoolFile.stepname, spoolFile.procstep, STRIP_CONTROL_CHARACTERS);
        expect(params.response.console.log).toHaveBeenNthCalledWith(2, spoolContent, STRIP_CONTROL_CHARACTERS);
        // The JSON response keeps the content as received
        expect(params.response.data.setObj).toHaveBeenCalledWith([expect.objectContaining({ data: spoolContent })]);
    });

    it("should not transform an error thrown from get jobs getJob API", async () => {
        const failMessage = "Something went wrong";
        let error;
        GetJobs.getJob = jest.fn((_session, _jobid) => {
            throw new ImperativeError({ msg: failMessage });
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        try {
            await handler.process(params);
        } catch (thrownError) {
            error = thrownError;
        }
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should not transform an error thrown from get jobs getSpoolFilesForJob API", async () => {
        const failMessage = "Something went wrong";
        let error;
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn((_session, _jobid) => {
            throw new ImperativeError({ msg: failMessage });
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        try {
            await handler.process(params);
        } catch (thrownError) {
            error = thrownError;
        }
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolFilesForJob).toHaveBeenCalledTimes(1);
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should not transform an error thrown from get jobs getSpoolContent API", async () => {
        const failMessage = "Something went wrong";
        let error;
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolFilesForJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_SPOOL_FILES;
        });
        GetJobs.getSpoolContent = jest.fn((_session, _spoolFile) => {
            throw new ImperativeError({ msg: failMessage });
        });
        const handler = new AllSpoolContentHandler.default();
        const params = Object.assign({}, ...[DEFAULT_PARAMETERS]);
        params.arguments.jobid = "JOB65536";
        try {
            await handler.process(params);
        } catch (thrownError) {
            error = thrownError;
        }
        const jobSession = handler["mSession"];

        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolFilesForJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContent).toHaveBeenCalledTimes(1);
        const firstSpoolFile = GetJobsData.SAMPLE_SPOOL_FILES[0];
        expect(GetJobs.getSpoolContent).toHaveBeenCalledWith(jobSession, firstSpoolFile, undefined,
            { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });
});
