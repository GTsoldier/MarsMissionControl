// Draws the pattern of the storm (about half a second) without stopping the page.
import { createBillows } from './billows.js';

const data = createBillows();
self.postMessage(data, [data.buffer]);
