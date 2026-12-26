import { createEngine } from './api';
import { connectWorker } from './worker';

export const { analyse, judgeMove, scanCourse, dispose } = createEngine(connectWorker);
