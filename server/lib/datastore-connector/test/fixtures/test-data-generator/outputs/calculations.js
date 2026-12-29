const fs = require("fs");
const path = require("path");

const INPUT_FILE1 = path.join(__dirname, "initial-datastores-10000.json");
const INPUT_FILE2 = path.join(__dirname, "initial-datastores-20000.json");
const INPUT_FILE3 = path.join(__dirname, "initial-datastores-36000.json");

console.log("Input file for 10K :", INPUT_FILE1);
console.log("Input file for 20K :", INPUT_FILE2);
console.log("Input file for 36k :", INPUT_FILE3);

function displayCounts(filePath) {
    // Read the JSON file
    const rawData = fs.readFileSync(filePath, "utf8");

    // Parse JSON into a JavaScript object
    const datastore = JSON.parse(rawData);

    // Access RunningDS
    const runningDS = datastore.RunningDS;

    console.log(`\nCounts for: ${path.basename(filePath)}`);

    console.log("Devices:", runningDS.device?.length ?? 0);

    console.log(
        "Device Models:",
        runningDS["device-model"]?.length ?? 0
    );

    console.log(
        "Device Groups:",
        runningDS["device-group"]?.length ?? 0
    );
}


console.log("DATASTORE RECORD COUNTS");

displayCounts(INPUT_FILE1);
displayCounts(INPUT_FILE2);
displayCounts(INPUT_FILE3);