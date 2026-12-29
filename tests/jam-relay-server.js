// server.js takes PORT but not a host, and logs "0" for an ephemeral port.
// Bind only to loopback and tell the parent the port the OS actually assigned.
import { Server } from 'node:http'

process.once('disconnect', () => process.exit())
const { listen } = Server.prototype
Server.prototype.listen = function (port, ready) {
	Server.prototype.listen = listen
	this.once('listening', () => process.send(this.address().port))
	return listen.call(this, port, '127.0.0.1', ready)
}
await import('../jam/sync/server.js')
