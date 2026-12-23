# p1ConsolidateDeviations

Categorizes the identified deviations into new, changed and cleared deviations.  
Calculates, compares and stores the input hash value for identification of changed deviations.  

Potential future work:  
The list of deviations has been composed from contributions of diverse monitoring functions.  
Ordering, aggregating, removing duplicates, prioritizing or resolving dependencies between these contributions might be added in future, if necessary.  

## Diagram

<p align="center">
  <img src="./p1ConsolidateDeviations.png" alt="p1ConsolidateDeviations diagram" width="320"/>
</p>

## Interface

Please find a detailed description of the [interface](./interface.yaml).  

## Variables

Please find a detailed description of the [variables](./variables.yaml).  

## Parameters

| Parameter Name                 | Description                                               |
|--------------------------------|-----------------------------------------------------------|
| calculateHashValueFunctionName | Name of the function for calculating the input hash value |

## NPM Module

[mw-sdn-p1-consolidate-deviations](https://www.npmjs.com/package/mw-sdn-p1-consolidate-deviations)
