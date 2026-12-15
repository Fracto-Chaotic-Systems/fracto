import {randomUUID} from 'node:crypto'
import {public_cors_response} from '@fracto/sdk/utils/Cors.js'

export const create_health_handler = (
   service_states,
   build_info = null,
   server_name = process.env.FRACTO_SERVER_NAME || null,
   startup_id = randomUUID(),
   inference = undefined,
) => (req, res) => {
   // Health responses contain only public status and build diagnostics.
   // Other Fracto browser UIs need to read them cross-origin without cookies.
   public_cors_response(res)
   const services = Object.fromEntries(service_states)
   const ready = [...service_states.values()].every(state => state === 'healthy')
   const current_server_name = typeof server_name === 'function' ? server_name() : server_name
   const configured_server_name = typeof current_server_name === 'string'
      ? current_server_name.trim() || null
      : null
   res.status(req.path === '/readyz' && !ready ? 503 : 200).json({
      contract_version: 1,
      startup_id,
      server_name: configured_server_name,
      status: ready ? 'ready' : 'starting',
      uptime_seconds: Math.round(process.uptime()),
      services,
      inference,
      build_info,
   })
}
