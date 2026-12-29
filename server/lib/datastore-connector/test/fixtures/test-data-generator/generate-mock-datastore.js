const fs = require("fs");
const path = require("path");

// Path to the original datastore JSON
const INPUT_FILE = path.join(__dirname, "..","initial-datastores.json");

// Folder where generated datasets will be saved
const OUTPUT_DIR = path.join(__dirname, "outputs");

console.log("Mock datastore generator started!");
console.log("Input file:", INPUT_FILE);
console.log("Output folder:", OUTPUT_DIR);

// Read the original datastore file
const rawData = fs.readFileSync(INPUT_FILE, "utf8");

// Convert JSON text into a JavaScript object
const datastore = JSON.parse(rawData);

console.log("\nDatastore loaded successfully!");
console.log("Top-level sections:", Object.keys(datastore));

// Inspect the RunningDS collections
const runningDS = datastore.RunningDS;

console.log("\nRunningDS keys:", Object.keys(runningDS));

console.log("\nExisting record counts:");

console.log("Devices:", runningDS.device?.length ?? 0);
console.log("Device Models:", runningDS["device-model"]?.length ?? 0);
console.log("Device Groups:", runningDS["device-group"]?.length ?? 0);
console.log("Firmware Resources:", runningDS["firmware-resource"]?.length ?? 0);


// // Display one existing Device
// console.log("\nSample Device:");
// console.log(JSON.stringify(runningDS.device[0], null, 2));

// // Display one existing Device Model
// console.log("\nSample Device Model:");
// console.log(JSON.stringify(runningDS["device-model"][0], null, 2));

// // Display one existing Device Group
// console.log("\nSample Device Group:");
// console.log(JSON.stringify(runningDS["device-group"][0], null, 2));

// // Display one existing Firmware Resource
// console.log("\nSample Firmware Resource:");
// console.log(JSON.stringify(runningDS["firmware-resource"][0], null, 2));

// Inspect all existing records in a compact format

// console.log("\n--- ALL DEVICES ---");

// runningDS.device.forEach((device) => {
//     console.log({
//         mountName: device["mount-name"],
//         model: device["device-model"],
//         firmwareCount: device["firmware-list"]?.length ?? 0,
//         firmware: device["firmware-list"]
//     });
// });

// console.log("\n--- ALL DEVICE MODELS ---");

// runningDS["device-model"].forEach((model) => {
//     console.log({
//         name: model.name,
//         approvalCount: model.approval?.length ?? 0,
//         approval: model.approval,
//         defaultGroup: model["default-device-group"]
//     });
// });

// console.log("\n--- ALL DEVICE GROUPS ---");

// runningDS["device-group"].forEach((group) => {
//     console.log({
//         label: group.label,
//         model: group["device-model"],
//         deviceCount: group.device?.length ?? 0,
//         targetFirmwareCount: group["target-firmware-list"]?.length ?? 0,
//         targetFirmware: group["target-firmware-list"]
//     });
// });

// console.log("\n--- ALL FIRMWARE RESOURCES ---");

// runningDS["firmware-resource"].forEach((resource) => {
//     console.log({
//         name: resource.name,
//         version: resource.version,
//         server: resource.server
//     });
// });

// Dataset generation configuration

const CONFIG = {
    seed: 12345,

    
    targets: {
    devices: [10000, 20000, 36000],
    deviceModels: 100,
    deviceGroups: 500
    },

    firmwareDistribution: {
        noFirmware: 0.20,
        oneFirmware: 0.40,
        multipleFirmware: 0.40
    }
};

console.log("\nGeneration configuration:");
console.log(CONFIG);

function createRandomGenerator(seed) {
    let currentSeed = seed;

    return function () {
        currentSeed = (currentSeed * 16807) % 2147483647;

        return (currentSeed - 1) / 2147483646;
    };
}

let random = createRandomGenerator(CONFIG.seed);

// console.log("\nRandom number test:");

// for (let i = 0; i < 5; i++) {
//     console.log(random());
// }

// console.log("\nRandom integer test:");

// Generate a random integer between min and max (inclusive)
function randomInt(min, max) {
    return Math.floor(random() * (max - min + 1)) + min;
}

// Select a random item from an array
function randomItem(array) {
    const index = randomInt(0, array.length - 1);

    return array[index];
}


// Create valid firmware references from existing resources
const firmwareResources = runningDS["firmware-resource"];

const firmwareReferences = firmwareResources.map((resource) => {
    return `${resource.name},${resource.version}`;
});

console.log("\nAvailable firmware references:");
console.log(firmwareReferences);

function generateDeviceModels(targetCount) {
    const models = [...runningDS["device-model"]];

    const existingModelNames = new Set(
        models.map((model) => model.name)
    );

    while (models.length < targetCount) {
        const modelNumber = models.length + 1;
        const modelName = `LOAD-DM-${String(modelNumber).padStart(3, "0")}`;

        if (existingModelNames.has(modelName)) {
            continue;
        }

        // Decide how many firmware approvals this model gets
        const approvalCount = randomInt(0, 3);

        const approvals = [];

        for (let i = 0; i < approvalCount; i++) {
            const firmware = randomItem(firmwareReferences);

            if (!approvals.includes(firmware)) {
                approvals.push(firmware);
            }
        }

        models.push({
            name: modelName,
            approval: approvals,
            "default-device-group": modelName
        });

        existingModelNames.add(modelName);
    }

    return models;
}

const generatedModels = generateDeviceModels(
    CONFIG.targets.deviceModels
);

console.log("\nGenerated Device Model count:", generatedModels.length);

// console.log("\nFirst 5 generated models:");
// console.log(generatedModels.slice(12, 17));

function generateDeviceGroups(models, targetCount) {
   const groups = runningDS["device-group"].map((group) => ({
        ...group,
        "target-firmware-list": [...group["target-firmware-list"]],
        device: [...group.device]
    }));

    const existingGroupLabels = new Set(
        groups.map((group) => group.label)
    );

    // Create one default group for every newly generated model
    const newModels = models.slice(
        runningDS["device-model"].length
    );

    newModels.forEach((model) => {
        const label = model["default-device-group"];

        const targetFirmwareList = model.approval.length > 0
            ? [{
                resource: randomItem(model.approval),
                status: "stand-by"
            }]
            : [];

        groups.push({
            label: label,
            "device-model": model.name,
            "target-firmware-list": targetFirmwareList,
            device: []
        });

        existingGroupLabels.add(label);
    });

    // Create additional groups until we reach the target
    while (groups.length < targetCount) {
        const groupNumber = groups.length + 1;
        const label = `LOAD-DG-${String(groupNumber).padStart(3, "0")}`;

        if (existingGroupLabels.has(label)) {
            continue;
        }

        const model = randomItem(models);

        groups.push({
            label: label,
            "device-model": model.name,
            "target-firmware-list": [],
            device: []
        });

        existingGroupLabels.add(label);
    }

    return groups;
}

const generatedGroups = generateDeviceGroups(
    generatedModels,
    CONFIG.targets.deviceGroups
);

// console.log("\nGenerated Device Group count:", generatedGroups.length);

// console.log("\nFirst 5 generated groups:");
// console.log(generatedGroups.slice(6, 11));

// Shuffle array elements using Fisher-Yates algorithm
function shuffleArray(array) {
    const shuffled = [...array];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = randomInt(0, i);

        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    return shuffled;
}

// Create exact firmware category assignments
function createFirmwareCategories(deviceCount) {
    const categories = [];

    const noFirmwareCount = Math.floor(
        deviceCount * CONFIG.firmwareDistribution.noFirmware
    );

    const oneFirmwareCount = Math.floor(
        deviceCount * CONFIG.firmwareDistribution.oneFirmware
    );

    const multipleFirmwareCount =
        deviceCount - noFirmwareCount - oneFirmwareCount;

    for (let i = 0; i < noFirmwareCount; i++) {
        categories.push("NO_FIRMWARE");
    }

    for (let i = 0; i < oneFirmwareCount; i++) {
        categories.push("ONE_FIRMWARE");
    }

    for (let i = 0; i < multipleFirmwareCount; i++) {
        categories.push("MULTIPLE_FIRMWARE");
    }

    return shuffleArray(categories);
}


// Generate firmware list based on assigned category
function generateFirmwareList(category) {
    if (category === "NO_FIRMWARE") {
        return [];
    }

    const firmwareCount = category === "ONE_FIRMWARE"
        ? 1
        : randomInt(2, 4);

    const firmwareList = [];
    const selectedReferences = new Set();

    while (firmwareList.length < firmwareCount) {
        const reference = randomItem(firmwareReferences);

        if (selectedReferences.has(reference)) {
            continue;
        }

        selectedReferences.add(reference);

        const [name, version] = reference.split(",");

        firmwareList.push({
            name: name,
            version: version,
            status: "stand-by"
        });
    }

    return firmwareList;
}

// Generate one Device record
function generateDevice(mountName, model, category) {
    return {
        "mount-name": mountName,
        "device-model": model.name,
        "last-update": generateLastUpdate(),
        "firmware-list": generateFirmwareList(category)
    };
}

// Generate a random timestamp within a fixed date range
function generateLastUpdate() {
    const startDate = new Date("2024-01-01T00:00:00Z").getTime();
    const endDate = new Date("2026-12-24T23:59:59Z").getTime();

    const timestamp = randomInt(startDate, endDate);

    return new Date(timestamp).toISOString();
}

// Organize Device Groups by Device Model
function groupGroupsByModel(groups) {
    const groupsByModel = new Map();

    groups.forEach((group) => {
        const modelName = group["device-model"];

        if (!groupsByModel.has(modelName)) {
            groupsByModel.set(modelName, []);
        }

        groupsByModel.get(modelName).push(group);
    });

    return groupsByModel;
}

const groupsByModel = groupGroupsByModel(generatedGroups);

function generateDevices(models, groupsByModel, targetCount) {
    const devices = [];
    const categories = createFirmwareCategories(targetCount);

    const existingMountNames = new Set(
        runningDS.device.map((device) => device["mount-name"])
    );

    for (let i = 0; i < targetCount; i++) {
        const model = randomItem(models);
        const availableGroups = groupsByModel.get(model.name);

        const group = randomItem(availableGroups);
        const mountName = `LOAD-DEVICE-${String(i + 1).padStart(6, "0")}`;

        if (existingMountNames.has(mountName)) {
            throw new Error(`Duplicate mount-name: ${mountName}`);
        }

        const device = generateDevice(
            mountName,
            model,
            categories[i]
        );

        devices.push(device);
        group.device.push(mountName);

        existingMountNames.add(mountName);
    }

    return devices;
}

function buildDatastore(targetDeviceCount) {
    // Start with a fresh copy of the original datastore
    const output = JSON.parse(JSON.stringify(datastore));

    const models = generateDeviceModels(CONFIG.targets.deviceModels);

    const groups = generateDeviceGroups(
        models,
        CONFIG.targets.deviceGroups
    );

    const groupsByModel = groupGroupsByModel(groups);

    // Existing devices are included in the final target count
    const newDeviceCount = targetDeviceCount - runningDS.device.length;

    const devices = generateDevices(
        models,
        groupsByModel,
        newDeviceCount
    );

    output.RunningDS["device-model"] = models;
    output.RunningDS["device-group"] = groups;
    output.RunningDS.device = [
        ...runningDS.device,
        ...devices
    ];

    return output;
}

function saveDatastore(targetDeviceCount) {
    // Reset randomness for reproducible output
    random = createRandomGenerator(CONFIG.seed);

    const output = buildDatastore(targetDeviceCount);

    const outputFile = path.join(
        OUTPUT_DIR,
        `initial-datastores-${targetDeviceCount}.json`
    );

    fs.writeFileSync(
        outputFile,
        JSON.stringify(output, null, 2),
        "utf8"
    );

    console.log(`Saved: ${outputFile}`);
    console.log(
        `Total Devices: ${output.RunningDS.device.length}`
    );
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });

function validateDatastoreFile(targetCount) {
    const filePath = path.join(
        OUTPUT_DIR,
        `initial-datastores-${targetCount}.json`
    );

    const output = JSON.parse(fs.readFileSync(filePath, "utf8"));

    const devices = output.RunningDS.device;
    const models = output.RunningDS["device-model"];
    const groups = output.RunningDS["device-group"];

        // Check unique Device Model names
        const modelnames = models.map((model) => model.name);

        const uniqueModelNamesValid =
            new Set(modelnames).size === modelnames.length;

        // Check unique Device Group labels
        const groupLabels = groups.map((group) => group.label);

        const uniqueGroupLabelsValid =
            new Set(groupLabels).size === groupLabels.length;

        console.log(
            "Unique Device Model names:",
            uniqueModelNamesValid ? "PASS" : "FAIL"
        );

        console.log(
            "Unique Device Group labels:",
            uniqueGroupLabelsValid ? "PASS" : "FAIL"
        );

    const generatedDevices = devices.filter(
        (device) => device["mount-name"].startsWith("LOAD-DEVICE-")
    );

    // Check total Device count
    const countValid = devices.length === targetCount;

    // Check mount-name uniqueness
    const mountNames = devices.map(
        (device) => device["mount-name"]
    );

    const uniqueNamesValid =
        new Set(mountNames).size === mountNames.length;

    // Check generated Device Model references
    const modelNames = new Set(
        models.map((model) => model.name)
    );

    const modelReferencesValid = generatedDevices.every(
        (device) => modelNames.has(device["device-model"])
    );

    // Check firmware distribution
    const noFirmware = generatedDevices.filter(
        (device) => device["firmware-list"].length === 0
    ).length;

    const oneFirmware = generatedDevices.filter(
        (device) => device["firmware-list"].length === 1
    ).length;

    const multipleFirmware = generatedDevices.filter(
        (device) => device["firmware-list"].length >= 2
    ).length;

    const expectedGeneratedCount =
        targetCount - runningDS.device.length;

    const expectedNoFirmware = Math.floor(
        expectedGeneratedCount * CONFIG.firmwareDistribution.noFirmware
    );

    const expectedOneFirmware = Math.floor(
        expectedGeneratedCount * CONFIG.firmwareDistribution.oneFirmware
    );

    const expectedMultipleFirmware =
        expectedGeneratedCount -
        expectedNoFirmware -
        expectedOneFirmware;

    const distributionValid =
        noFirmware === expectedNoFirmware &&
        oneFirmware === expectedOneFirmware &&
        multipleFirmware === expectedMultipleFirmware;

    // Validate Device-to-Group relationships
            // const groups = output.RunningDS["device-group"];

            const deviceByName = new Map(
                generatedDevices.map((device) => [
                    device["mount-name"],
                    device
                ])
            );

            const groupAssignments = new Map();

            groups.forEach((group) => {
                group.device.forEach((mountName) => {
                    if (deviceByName.has(mountName)) {
                        groupAssignments.set(
                            mountName,
                            (groupAssignments.get(mountName) || 0) + 1
                        );

                        const device = deviceByName.get(mountName);

                        if (device["device-model"] !== group["device-model"]) {
                            groupAssignments.set(mountName, -1);
                        }
                    }
                });
            });

        const groupReferencesValid = generatedDevices.every(
            (device) => groupAssignments.get(device["mount-name"]) === 1
        );

        console.log(
            "Device-Group relationships:",
            groupReferencesValid ? "PASS" : "FAIL"
        );
       

                    // Validate Device references inside Device Groups
            const allDevicesByName = new Map(
                devices.map((device) => [
                    device["mount-name"],
                    device
                ])
            );

            const groupDeviceReferencesValid = groups.every((group) =>
                group.device.every((mountName) => {
                    const device = allDevicesByName.get(mountName);

                    return (
                        device !== undefined &&
                        device["device-model"] === group["device-model"]
                    );
                })
            );

            console.log(
                "Device references inside groups:",
                groupDeviceReferencesValid ? "PASS" : "FAIL"
            );

    // Validate Device firmware references
        const firmwareResources = output.RunningDS["firmware-resource"];

        const validFirmwareReferences = new Set(
            firmwareResources.map(
                (resource) => `${resource.name},${resource.version}`
            )
        );

        const firmwareReferencesValid = generatedDevices.every((device) =>
            device["firmware-list"].every((firmware) =>
                validFirmwareReferences.has(
                    `${firmware.name},${firmware.version}`
                )
            )
        );

        console.log(
            "Firmware references:",
            firmwareReferencesValid ? "PASS" : "FAIL"
        );

        // Validate firmware references inside Device Groups
            const groupFirmwareReferencesValid = groups.every((group) =>
                group["target-firmware-list"].every((firmware) =>
                    validFirmwareReferences.has(firmware.resource)
                )
            );

            console.log(
                "Device Group firmware references:",
                groupFirmwareReferencesValid ? "PASS" : "FAIL"
            );

            // Validate duplicate firmware entries in generated Devices
            const duplicateFirmwareValid = generatedDevices.every((device) => {
                const references = device["firmware-list"].map(
                    (firmware) => `${firmware.name},${firmware.version}`
                );

                return new Set(references).size === references.length;
            });

            console.log(
                "Duplicate firmware entries:",
                duplicateFirmwareValid ? "PASS" : "FAIL"
            );

        // Validate Device Model references
        const groupsByLabel = new Set(
            groups.map((group) => group.label)
        );


        // const invalidDefaultGroups = models.filter(
        //     (model) =>
        //         !groupsByLabel.has(model["default-device-group"])
        // );

            const generatedModels = models.filter(
    (model) => model.name.startsWith("LOAD-DM-")
);

        const invalidDefaultGroups = generatedModels.filter(
    (model) =>
        !groupsByLabel.has(model["default-device-group"])
);

        console.log(
            "Models with missing default groups:",
            invalidDefaultGroups
        );

        // const modelDefaultsValid = models.every((model) =>
        //     groupsByLabel.has(model["default-device-group"])
        // );

const modelDefaultsValid = generatedModels.every((model) =>
    groupsByLabel.has(model["default-device-group"])
);

        const modelApprovalsValid = models.every((model) =>
            model.approval.every((reference) =>
                validFirmwareReferences.has(reference)
            )
        );

        console.log(
            "Device Model default groups:",
            modelDefaultsValid ? "PASS" : "FAIL"
        );

        console.log(
            "Device Model firmware approvals:",
            modelApprovalsValid ? "PASS" : "FAIL"
        );

    console.log(`\nValidation: ${targetCount} Devices`);
    console.log("Total Device count:", countValid ? "PASS" : "FAIL");
    console.log("Unique mount names:", uniqueNamesValid ? "PASS" : "FAIL");
    console.log("Device Model references:", modelReferencesValid ? "PASS" : "FAIL");
    console.log("Firmware distribution:", distributionValid ? "PASS" : "FAIL");

    console.log("Firmware counts:", {
        noFirmware,
        oneFirmware,
        multipleFirmware
    });

    if (
        !countValid ||
        !uniqueNamesValid ||
        !modelReferencesValid ||
        !distributionValid ||
        !groupReferencesValid ||
        !firmwareReferencesValid ||
        !modelDefaultsValid ||
        !modelApprovalsValid ||
        !groupDeviceReferencesValid ||
        !uniqueModelNamesValid ||
        !uniqueGroupLabelsValid ||
        !groupFirmwareReferencesValid ||
        !duplicateFirmwareValid
    ) {
        throw new Error(`Validation failed for ${targetCount} Devices`);
    }
}


console.log("\nGenerating final datasets...");

CONFIG.targets.devices.forEach((targetCount) => {
    saveDatastore(targetCount);
    validateDatastoreFile(targetCount);
});

console.log("\nAll datasets generated and validated successfully!");

