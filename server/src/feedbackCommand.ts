import { runFeedbackReport } from './feedbackReport.ts';

// The command lives in src/ and not in tools/, because the image carries src/ only and Kevin runs it inside the container.
const { code, out, err } = runFeedbackReport(process.argv.slice(2));
if (out) {console.log(out);}
if (err) {console.error(err);}
process.exitCode = code;
