// See definition.js for why this only re-exports. The mulmorecast tools use node: modules, so they live in server/.
export { executeWithMulmorecast as execute } from "../../server/backends/media/editVideoRecast.js";
