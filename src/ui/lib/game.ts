import { getReviewLogs } from '../../db';
import { gameState } from '../../learning';

/** Numbers local days, daylight saving included. */
const localDay = (at: number) => Math.floor((at - new Date(at).getTimezoneOffset() * 60_000) / 86_400_000);
export const loadGame = async () => gameState(await getReviewLogs(0), Date.now(), localDay);

const WHY_KEY = 'opening-trainer:why';
export const bestKey = (courseId: string) => `opening-trainer:survival:${courseId}`;
export { WHY_KEY };
