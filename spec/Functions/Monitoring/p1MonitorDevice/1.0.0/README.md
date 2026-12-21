# p1MonitorDevice

Executes the firmwareStructure specific monitoringFunction and the consequent deviation handling.  

The processing of the device is terminated,  
\- if the DeviceModel definition is not existing and/or the firmwareStructure in undefined  
\- if there is no specific monitoring function associated with the firmwareStructure in the p1MonitorDevice function's Parameters  

## Diagram

<p align="center">
  <img src="./p1MonitorDevice.png" alt="p1MonitorDevice diagram" width="320"/>
</p>

## Interface

Please find a detailed description of the [interface](./interface.yaml).

## Variables

Please find a detailed description of the [variables](./variables.yaml).

## Parameters

| Parameter Name               | Description                                                                                                                                                                                                                               |
|------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| [firmwareStructure]          | Special usage of the Parameters. For all Parameters with attribute description==specificMonitoringFunctionName, attribute value contains the name of the subfunction to be called for monitoring a device of a specific firmwareStructure |
| handleDeviationsFunctionName | Name of the function for handling deviations                                                                                                                                                                                              |

## NPM Module

[mw-sdn-p1-monitor-device](https://www.npmjs.com/package/mw-sdn-p1-monitor-device)
