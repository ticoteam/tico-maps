// A CommonJS (Jest) test file can require the fakes.
import testing = require("@ticodev/maps/testing")
const mock: ReturnType<typeof testing.mockTicoMaps> = testing.mockTicoMaps()
void mock
