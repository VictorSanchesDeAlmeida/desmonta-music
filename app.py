"""Desmonta: servidor local que separa músicas com o Stem Fission.

Roda só neste computador (127.0.0.1). As músicas separadas ficam na pasta "musicas".
"""

import gc
import json
import mimetypes
import queue
import re
import secrets
import shutil
import sys
import threading
import time
import traceback
import wave
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

RAIZ = Path(__file__).resolve().parent
ESTATICOS = RAIZ / "static"
MUSICAS = RAIZ / "musicas"
PORTA = 8765
TAXA = 44100
MAX_MINUTOS = 15
FAIXAS = ("vocals", "drums", "bass", "other")

# Opção da tela -> (modelo, qualidade do Stem Fission)
MODOS = {
    "rapido": ("v1-Small", "medium"),
    "melhor": ("v1-Large", "medium"),
    "maxima": ("v1-Large", "highest"),
}


class Separador:
    """Mantém um modelo carregado por vez e informa o progresso."""

    def __init__(self):
        self.modo = None
        self.modelo = None

    def separar(self, onda, modo, avisar):
        import torch
        from stem_fission import StemSeparator

        if self.modo != modo:
            avisar("carregando", 0)
            self.liberar()
            nome, qualidade = MODOS[modo]
            self.modelo = StemSeparator.from_pretrained(nome, quality=qualidade)
            self.modo = modo

        # O Stem Fission processa a música em trechos de 8 s. Contamos os trechos para
        # mostrar o progresso (por isso o requirements.txt fixa a versão do pacote).
        original = type(self.modelo)._separate_chunk
        trecho = 8 * TAXA
        salto = trecho // self.modelo.overlap
        amostras = onda.shape[1]
        margem = trecho - salto
        extra = margem if amostras > 2 * margem else 0
        total = max(1, len(range(0, extra + amostras, salto)))
        feitos = 0

        def contar(pedaco):
            nonlocal feitos
            saida = original(self.modelo, pedaco)
            feitos += 1
            avisar("separando", min(99, round(100 * feitos / total)))
            return saida

        self.modelo._separate_chunk = contar
        avisar("separando", 0)
        try:
            return self.modelo.separate(torch.from_numpy(onda), TAXA)
        finally:
            del self.modelo._separate_chunk

    def liberar(self):
        self.modelo = self.modo = None
        gc.collect()
        if "torch" in sys.modules:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()


tarefas = {}
fila = queue.Queue()
separador = Separador()


def salvar_faixas(pasta, faixas):
    """Grava as faixas em WAV de 16 bits, com o mesmo ganho em todas para não distorcer."""
    import numpy as np

    pico = max(float(f.abs().max()) for f in faixas.values())
    ganho = 32767 / max(1.0, pico)
    for nome, faixa in faixas.items():
        dados = np.round(faixa.numpy().T * ganho).astype("<i2")
        with wave.open(str(pasta / f"{nome}.wav"), "wb") as arquivo:
            arquivo.setnchannels(2)
            arquivo.setsampwidth(2)
            arquivo.setframerate(TAXA)
            arquivo.writeframes(dados.tobytes())


def explicar(erro):
    texto = f"{type(erro).__name__}: {erro}"
    if "out of memory" in texto.lower():
        return "Faltou memória na placa de vídeo. Feche jogos e outros programas ou use o modo Rápido."
    if "urlopen" in texto or "HTTPError" in texto or "URLError" in texto:
        return "Não consegui baixar o modelo. Confira a internet e tente de novo."
    if isinstance(erro, ImportError):
        return "As dependências não foram instaladas ou são de outra versão do Python. Refaça a instalação do README."
    return f"Algo deu errado ao separar: {texto[:300]}"


def trabalhar():
    while True:
        id_, dados, nome, modo = fila.get()
        tarefa = tarefas[id_]

        def avisar(etapa, progresso, tarefa=tarefa):
            tarefa.update(etapa=etapa, progresso=progresso)

        pasta = MUSICAS / id_
        try:
            import numpy as np

            onda = np.frombuffer(dados, dtype="<f4").reshape(-1, 2).T.copy()
            inicio = time.time()
            faixas = separador.separar(onda, modo, avisar)
            pasta.mkdir(parents=True)
            salvar_faixas(pasta, faixas)
            info = {
                "id": id_,
                "nome": nome,
                "modo": modo,
                "duracao": onda.shape[1] / TAXA,
                "criada": time.time(),
                "levou": round(time.time() - inicio, 1),
            }
            (pasta / "info.json").write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")
            avisar("pronto", 100)
        except Exception as erro:
            traceback.print_exc()
            shutil.rmtree(pasta, ignore_errors=True)
            separador.liberar()
            tarefa.update(etapa="erro", erro=explicar(erro))
        finally:
            del dados


def listar():
    lista = []
    for arquivo in MUSICAS.glob("*/info.json"):
        try:
            lista.append(json.loads(arquivo.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            continue
    return sorted(lista, key=lambda m: m.get("criada", 0), reverse=True)


class Servidor(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *args):
        pass

    def permitido(self):
        """Recusa pedidos vindos de outros sites abertos no navegador."""
        porta = self.server.server_address[1]
        validos = {f"127.0.0.1:{porta}", f"localhost:{porta}"}
        origem = self.headers.get("Origin")
        if self.headers.get("Host") in validos and (origem is None or urlsplit(origem).netloc in validos):
            return True
        self.close_connection = True
        self.json({"erro": "Pedido recusado."}, 403)
        return False

    def json(self, dados, codigo=200):
        self.enviar(json.dumps(dados, ensure_ascii=False).encode(), "application/json; charset=utf-8", codigo)

    def enviar(self, corpo, tipo, codigo=200):
        self.send_response(codigo)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(corpo)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(corpo)

    def arquivo(self, caminho):
        if not caminho.is_file():
            return self.json({"erro": "Não encontrado."}, 404)
        tipo = {".js": "text/javascript", ".webp": "image/webp", ".ttf": "font/ttf", ".wav": "audio/wav"}.get(
            caminho.suffix
        ) or mimetypes.guess_type(caminho.name)[0]
        self.enviar(caminho.read_bytes(), tipo or "application/octet-stream")

    def do_GET(self):
        if not self.permitido():
            return
        caminho = unquote(urlsplit(self.path).path)
        if caminho == "/":
            return self.arquivo(ESTATICOS / "index.html")
        if caminho == "/api/musicas":
            return self.json(listar())
        if achou := re.fullmatch(r"/api/tarefas/([0-9a-f]{12})", caminho):
            tarefa = tarefas.get(achou[1])
            return self.json(tarefa) if tarefa else self.json({"erro": "Não encontrado."}, 404)
        if achou := re.fullmatch(rf"/musicas/([0-9a-f]{{12}})/({'|'.join(FAIXAS)})\.wav", caminho):
            return self.arquivo(MUSICAS / achou[1] / f"{achou[2]}.wav")
        if achou := re.fullmatch(r"/static/((?:[\w-]+/)?[\w-]+\.\w+)", caminho):
            return self.arquivo(ESTATICOS / achou[1])
        self.json({"erro": "Não encontrado."}, 404)

    def do_POST(self):
        if not self.permitido():
            return
        url = urlsplit(self.path)
        if url.path != "/api/separar":
            self.close_connection = True
            return self.json({"erro": "Não encontrado."}, 404)
        campos = parse_qs(url.query)
        nome = campos.get("nome", ["Música"])[0][:200]
        modo = campos.get("modo", ["rapido"])[0]
        tamanho = int(self.headers.get("Content-Length") or 0)
        if modo not in MODOS or tamanho < 8 * TAXA or tamanho % 8 or tamanho > MAX_MINUTOS * 60 * TAXA * 8:
            self.close_connection = True
            return self.json({"erro": f"Use uma música de 1 segundo a {MAX_MINUTOS} minutos."}, 400)
        dados = self.rfile.read(tamanho)
        id_ = secrets.token_hex(6)
        tarefas[id_] = {"id": id_, "etapa": "fila", "progresso": 0}
        fila.put((id_, dados, nome, modo))
        self.json({"id": id_})

    def do_DELETE(self):
        if not self.permitido():
            return
        achou = re.fullmatch(r"/api/musicas/([0-9a-f]{12})", urlsplit(self.path).path)
        if not achou or not (MUSICAS / achou[1]).is_dir():
            return self.json({"erro": "Não encontrado."}, 404)
        shutil.rmtree(MUSICAS / achou[1])
        self.json({"ok": True})


def placa():
    try:
        import torch
    except ModuleNotFoundError:
        return "Stem Fission não instalado (veja o README): só a música de demonstração vai funcionar."
    except (ImportError, OSError):
        versao = f"{sys.version_info.major}.{sys.version_info.minor}"
        return (
            f"O PyTorch está instalado, mas não abriu com este Python ({versao}).\n"
            "Apague a pasta .venv e refaça a instalação do README. Por enquanto, só a demonstração vai funcionar."
        )
    if torch.cuda.is_available():
        memoria = torch.cuda.get_device_properties(0).total_memory / 2**30
        return f"Placa: {torch.cuda.get_device_name(0)} ({memoria:.0f} GB)"
    return "Nenhuma placa NVIDIA encontrada. Vai funcionar no processador, mas bem devagar."


def main():
    MUSICAS.mkdir(exist_ok=True)
    try:
        servidor = ThreadingHTTPServer(("127.0.0.1", PORTA), Servidor)
    except OSError:
        print("O Desmonta já está rodando em outro terminal.")
        webbrowser.open(f"http://127.0.0.1:{PORTA}")
        return
    servidor.daemon_threads = True
    threading.Thread(target=trabalhar, daemon=True).start()
    print(placa())
    print(f"\nDesmonta aberto em http://127.0.0.1:{PORTA}")
    print("Para encerrar, aperte Ctrl+C.\n")
    if "--sem-navegador" not in sys.argv:
        webbrowser.open(f"http://127.0.0.1:{PORTA}")
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
