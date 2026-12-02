// A CommonJS (Jest) test file can require the fakes.
import testing = require("@tico/maps/testing")
const mock: ReturnType<typeof testing.mockTicoMaps> = testing.mockTicoMaps()
void mock
