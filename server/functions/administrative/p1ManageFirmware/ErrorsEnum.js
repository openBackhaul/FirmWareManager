'use strict';

// Error messages of p1ManageFirmware, as listed in its spec
module.exports = Object.freeze({
  FIRMWARE_MANAGEMENT_STOPPED: 'Firmware management stopped',
  ES_ADDRESSES_NOT_LOADED: 'firmware management stopped as ElasticSearch addresses could not be loaded',
  DOMAIN_CONTROLLER_NOT_LOADED: 'firmware management stopped as initial DomainController data or StartupDS could not be loaded',
});
