# p1HandleDeviations

Executes sub-functions for consolidating, documenting, and notifying Deviations.  

## Diagram

<p align="center">
  <img src="./p1HandleDeviations.png" alt="p1HandleDeviations diagram" width="320"/>
</p>

## Interface

Please find a detailed description of the [interface](./interface.yaml).

## Variables

Please find a detailed description of the [variables](./variables.yaml).

## Parameters

| Parameter Name                     | Description                                                           |
|------------------------------------|-----------------------------------------------------------------------|
| consolidateDeviationsFunctionName  | Name of the function for consolidating and categorizing Deviations    |
| documentDeviationsFunctionName     | Name of the function for updating [Deviation] in the DomainController |
| notifyDeviationChangesFunctionName | Name of the function for notifying about Deviation changes            |

## NPM Module

[mw-sdn-p1-handle-deviations](https://www.npmjs.com/package/mw-sdn-p1-handle-deviations)
