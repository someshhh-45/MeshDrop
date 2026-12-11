package org.meshdrop.mobile

import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executors
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

class ProbeTransport(private val received: () -> Unit) : AutoCloseable {
    private val server = ServerSocket(0)
    private val acceptor = Executors.newSingleThreadExecutor()
    private val workers = ThreadPoolExecutor(2, 4, 30, TimeUnit.SECONDS, ArrayBlockingQueue(16))
    private val sender = Executors.newSingleThreadExecutor()
    val port: Int get() = server.localPort
    fun start() {
        acceptor.execute {
            while (!server.isClosed) {
                val client = try { server.accept() } catch (_: Exception) { break }
                try {
                    workers.execute {
                        client.use { socket ->
                            runCatching {
                                socket.soTimeout = 2000
                                val nonce = ProbeProtocol.read(DataInputStream(socket.getInputStream()))
                                ProbeProtocol.write(DataOutputStream(socket.getOutputStream()), nonce)
                                received()
                            }
                        }
                    }
                } catch (_: Exception) { client.close() }
            }
        }
    }
    fun probe(targets: List<InetSocketAddress>, completed: (Int, Int) -> Unit) {
        sender.execute {
            var acknowledgements = 0
            val limited = targets.take(16)
            for (address in limited) {
                if (Thread.currentThread().isInterrupted) break
                val ok = runCatching {
                    Socket().use { socket ->
                        socket.connect(address, 2000); socket.soTimeout = 2000
                        val nonce = UUID.randomUUID()
                        ProbeProtocol.write(DataOutputStream(socket.getOutputStream()), nonce)
                        ProbeProtocol.read(DataInputStream(socket.getInputStream())) == nonce
                    }
                }.getOrDefault(false)
                if (ok) acknowledgements++
            }
            completed(acknowledgements, limited.size)
        }
    }
    override fun close() {
        server.close(); acceptor.shutdownNow(); workers.shutdown(); sender.shutdownNow()
    }
}
