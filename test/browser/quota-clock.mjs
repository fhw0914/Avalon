// Test-only preload. Advance the CI-local clock across UTC midnight without
// exposing any test, counter, reset or clock endpoint through the application.
import {readFileSync} from 'node:fs';
const file=process.env.AVALON_QA_CLOCK;
if(!file || !process.env.RUNNER_TEMP || !file.startsWith(process.env.RUNNER_TEMP+'/'))throw Error('Expected a disposable CI clock');
const realNow=Date.now.bind(Date);
Date.now=()=>realNow()+Number(readFileSync(file,'utf8'));
