# listExistingToDoCodes

Returns list of existing ToDoCodes, including their respective description and consequent ImplementationFunction.  

**Concept:**  

The ToDo codes get assigned by the AnalysisFunctions (MonitoringFunctions) whenever a deviation between OperationalDS and RunningDS is detected.  
The ImplementationFunctions are translating these ToDo codes into concrete actions on the managed domain.  

**Index:**  

| ToDo Code                    | Description                                                                                 |
|------------------------------|---------------------------------------------------------------------------------------------|
| [§261201:1549]_{deviceModel} | The MainFirmwarePackage, which is specified in the input, is to be downloaded to the device |
| [§261201:1604]_{deviceModel} | The MainFirmwarePackage, which is specified in the input, is to be activated on the device  |

| ToDo Code                    | AnalysisFunction                                                  | ImplementationFunction                                            |
|------------------------------|-------------------------------------------------------------------|-------------------------------------------------------------------|
| [§261201:1549]_{deviceModel} | [p1AnalyzeMainFirmwarePackage](../p1AnalyzeMainFirmwarePackage/)  |                                                                   |
| [§261201:1604]_{deviceModel} | [p1AnalyzeMainFirmwarePackage](../p1AnalyzeMainFirmwarePackage/)  |                                                                   |

## Diagram

<p align="center">
  <img src="./listExistingToDoCodes.png" alt="listExistingToDoCodes diagram" width="250" />
</p>

## Interface

Please find a detailed description of the interface in the [openAPI specification](../../../FirmWareManager.yaml).  

## Variables

./.  

## Error Codes

|#| Code | Message                             |
|-|------|-------------------------------------|
|1| 401  | Unauthorized                        |

## Parameters

./.  

## NPM Module

[onf-core-model-ap](https://www.npmjs.com/package/onf-core-model-ap) to be complemented.  
