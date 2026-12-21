// Only the disposable hosted verifier uses this owner configuration.
// Keep the ordinary production entry, assets and migrations.
import { workerConfig } from '../vite.config.ts'

export default workerConfig([{ binding: 'RATTAN_ACTIONS', service: 'rattan-journey-source' }])
