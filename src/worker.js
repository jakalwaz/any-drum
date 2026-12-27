import { solveDrum } from './solve.js';
onmessage = ({ data: { key, outline } }) => {
  try {
    const drum = solveDrum(outline);
    postMessage({ key, drum }, [drum.modes.buffer, drum.nodes.buffer, drum.six.buffer, drum.lambda.buffer]);
  } catch (e) { postMessage({ key, error: e.message }); }
};
