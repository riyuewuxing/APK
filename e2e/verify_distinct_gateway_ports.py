"""Isolated public socket regression; exact port selector excerpt, not desktop app E2E."""
import socket

def _pick_free_port(
    preferred_port: int = 8501,
    bind_host: str = "127.0.0.1",
    *,
    excluded_ports: frozenset[int] = frozenset(),
) -> int:
    probe_host = "127.0.0.1" if bind_host in {"0.0.0.0", ""} else bind_host
    for candidate in range(preferred_port, min(preferred_port + 30, 65536)):
        if candidate in excluded_ports:
            continue
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(0.2)
            if s.connect_ex((probe_host, candidate)) != 0:
                try:
                    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as bind_test:
                        bind_test.bind((bind_host, candidate))
                    return candidate
                except OSError:
                    continue
    for _ in range(8):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.bind((bind_host, 0))
            candidate = int(s.getsockname()[1])
            if candidate not in excluded_ports:
                return candidate
    raise OSError("Could not select a distinct free port")


if __name__ == "__main__":
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as occupied:
        occupied.bind(("127.0.0.1", 0))
        occupied.listen()
        desktop = _pick_free_port(occupied.getsockname()[1])
        mobile = _pick_free_port(desktop, bind_host="0.0.0.0", excluded_ports=frozenset({desktop}))
        assert desktop != mobile
        assert mobile != occupied.getsockname()[1]
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as host_socket:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as mobile_socket:
                host_socket.bind(("127.0.0.1", desktop))
                mobile_socket.bind(("0.0.0.0", mobile))
                host_socket.listen()
                mobile_socket.listen()
                print("PORT_SELECTION_FIXTURE_PASS", desktop, mobile)
