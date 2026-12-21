# Detailed Approach

It has been decided to follow a deterministic approach.  

Two cases have been analyzed to derive a generic process:  

- A new device with a completely unknown configuration
- Inactive firmware is to be replaced with firmware that is to be activated

## Assumptions

Assumptions about the characteristics of the devices:  

- The device has two firmware banks.
- One bank is active and the other is inactive.
- The active bank contains the firmware that is currently running.
- Download and activation are two separate operations.
- During a download, the new firmware is written to the inactive bank.
- During activation, the inactive bank becomes the active bank, and vice versa.
- Firmware versions can be downloaded and activated in any order.

## State Diagrams

**Legend for the state diagrams:**  

- The states (e.g. {x, y\*}) describe the contents of the two firmware banks.
  - {x, y\*} == {y\*, x}
  - x and y represent unknown firmware versions.
  - \* marks the active firmware.
  - a and b represent the precisely specified firmware versions in the target configuration.
- The transitions describe possible operations.
  - +a and +b mark the download of firmware version a and b, respectively.
  - a\* and b\* mark the activation of firmware version a and b, respectively.

Since a download or activation operation requires a deviation from the target configuration to exist, the number of transitions leaving a state decreases as the current state gets closer to the target configuration.  

**New device with a completely unknown configuration:**  

The target configuration {a, b\*} must be reached starting from the configuration {x, y\*}.  

<p align="center">
  <img src="./diagrams/MainFwAtNewDevice.png" alt="Main Firmware at New Device" width="150"/>
</p>

**Inactive firmware is to be replaced with firmware that is to be activated:**  

The target configuration {a, b\*} must be reached starting from the configuration {x, a\*}.  

<p align="center">
  <img src="./diagrams/NewMainFwAtExistingDevice.png" alt="New Main Firmware at Existing Device" width="100"/>
</p>
