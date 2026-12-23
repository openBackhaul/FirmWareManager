# Status of Function Specifications

This is a temporary administrative document for keeping track of the status of the function specifications.  
It is not part of the specification itself.  
It shall be deleted once the service specifications are complete.  

1 = "Sequence diagram"  
2 = "Readme"  
3 = "Review"  
4 = "interface.yaml"  
5 = "variables.yaml"  
6 = "Review"  
7 = "TestCaseCollection"  

Ka = Katharina  
Th = Thorsten

## Interpretation

### Preparing devices

| Function        |  1  |  2  |  3  |  4  |  5  |  6  |  7  | lot |
|-----------------|-----|-----|-----|-----|-----|-----|-----|-----|
| p1CreateDevices | Th  | Th  |     | Th  | Th  | Ka  |     | 6   |
| p1DeleteDevices | Th  | Th  |     | Th  | Th  | K   |     | 6   |

### Purging DeviceGroups

| Function            |  1  |  2  |  3  |  4  |  5  |  6  |  7  | lot |
|---------------------|-----|-----|-----|-----|-----|-----|-----|-----|
| p1PurgeDeviceGroups | Th  | Th  |     | Th  | Th  | K   |     | 6   |

## Validation

Es wurden Verzeichnisse und README-Dateien für drei ValidationFunctions erstellt.  
Deren Struktur und Sinnhaftigkeit muss jedoch noch einmal geprüft werden.  

### Measurement

| Function                               |  1  |  2  |  3  |  4  |  5  |  6  |  7  | lot |
|----------------------------------------|-----|-----|-----|-----|-----|-----|-----|-----|
| p1MeasureDomain                        | Th  | Th  |     | Th  | Th  | K   |     |  5  |
| . p1ListUpdatedCcs                     | Th  | Th  |     | Th  | Th  | Ka  |     |  5  |
| . p1MeasureDevice                      | Th  | Th  | Ka  | Th  | Th  | K   |     |  5  |
| . p2MeasureDevice                      | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1CreateOperationalDevice           | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1CompleteDeviceObject              | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1ComplementSingleFirmware         | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1ComplementSeparatedNpuRauToo     | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1ComplementSeparatedAppToo        | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1ComplementSeparatedBootWebOduToo | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1MeasureHw                         | Th  | Th  | Ka  | Th  | Th  | K   |     |  5  |
| .. p2MeasureHw                         | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1MeasureFw                         | Th  | Th  | Ka  | Th  | Th  | K   |     |  5  |
| ... p1ExtractSingleFirmware            | Th  | Th  | Ka  | Th  | Th  | Ka  |     |  5  |
| ... p1ExtractSeparatedNpuRauToo        | Th  | Th  |     | Th  | Th  | K   |     |  5  |
| ... p1ExtractSeparatedAppToo           | Th  | Th  |     | Th  | Th  | K   |     |  5  |
| ... p1ExtractSeparatedBootWebOduToo    | Th  | Th  |     | Th  | Th  | Ka  |     |  5  |

### Monitoring

| Function                               |  1  |  2  |  3  |  4  |  5  |  6  |  7  | lot |
|----------------------------------------|-----|-----|-----|-----|-----|-----|-----|-----|
| p1MonitorDomain                        | Th  | Th  |     | Th  | Th  |     |     |     |
| . p1MonitorDevice                      | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1MonitorSingleFirmware             | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1AnalyzeMainFirmwarePackage       | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1MonitorSeparatedAppToo            | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeAppFirmware               | tbd |     |     |     |     |     |     |     |
| .. p1MonitorSeparatedNpuRauToo         | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeNpuFirmware               | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeRauFirmware               | tbd |     |     |     |     |     |     |     |
| .. p1MonitorSeparatedBootWebOduToo     | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeBootFirmware              | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeWebServer                 | tbd |     |     |     |     |     |     |     |
| ... p1AnalyzeOduFirmware               | tbd |     |     |     |     |     |     |     |
| . p1HandleDeviations                   | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1ConsolidateDeviations             | Th  | Th  |     | Th  | Th  |     |     |     |
| ... p1CalculateHashValue               | Th  | Th  |     | Th  | /   |     |     |     |
| .. p1DocumentDeviations                | Th  | Th  |     | Th  | Th  |     |     |     |
| .. p1NotifyDeviationChanges            |     |     |     |     |     |     |     |     |

tbd = to be defined  

### Administrative

| Function                     |  1  |  2  |  3  |  4  |  5  |  6  |  7  | lot |
|------------------------------|-----|-----|-----|-----|-----|-----|-----|-----|
| p1ManageFirmware             | Th  | Th  |     | Th  | Th  | Ka  |     |  1  |
| . p1LoadEsAddresses          | Th  | Th  |     | Th  | Th  | Ka  |     |  1  |
| .. p1LoadParameters          | /   | Th  |     | /   | /   | /   |     |  1  |
| .. p1ResolveEsAddress        | /   | Th  |     | /   | /   | /   |     |  1  |
| . p1CreateDcFromStartupDS    | Th  | Th  |     | Th  | Th  | Ka  |     |  1  |
| . p1Pulser                   | Th  | Th  |     | Th  | Th  | Ka  |     |  1  |
| .. p1TrimHistoricalErrorList | Th  | Th  |     | Th  | Th  | Ka  |     |  1  |
