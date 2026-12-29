# Desmonta

O Desmonta separa uma música em voz, bateria, baixo e outros instrumentos e abre tudo numa mesa de som no navegador. A ideia é ensaiar em cima da gravação original: você tira o baixo, por exemplo, e toca a linha dele junto com o resto da banda.

![Mesa de som com as quatro faixas](docs/mesa.png)

Quem faz a separação é o [Stem Fission](https://github.com/facebookresearch/stem-fission), modelo que a Meta publicou com código e pesos abertos. O projeto coloca uma interface em volta dele. Dá para silenciar ou isolar cada faixa, mexer no volume, repetir um trecho difícil e diminuir a velocidade até 50% sem mudar o tom. A mixagem que você montar pode ser baixada em WAV.

Tudo roda na sua máquina, e as músicas não são enviadas para nenhum servidor.

## Instalação

Você vai precisar de:

- Python 3.11 ou mais novo
- Placa de vídeo NVIDIA, com 4 GB de memória para o modelo menor ou 7 GB para o maior
- Cerca de 15 GB livres em disco, contando o PyTorch e os modelos

Entre na pasta do projeto e crie um ambiente virtual:

```
python -m venv .venv
.venv\Scripts\activate
```

No Linux, a ativação é `source .venv/bin/activate`.

Se a pasta `.venv` já existir, apague-a antes. Os pacotes são instalados para uma versão específica do Python, e recriar o ambiente por cima com outra versão faz o PyTorch parar de abrir.

Instale o PyTorch com suporte à placa de vídeo e depois as outras dependências:

```
pip install torch torchaudio torchcodec --index-url https://download.pytorch.org/whl/cu132
pip install -r requirements.txt
```

O `cu132` é a versão do CUDA. Se a sua placa ou o driver forem mais antigos, veja qual usar no [site do PyTorch](https://pytorch.org/get-started/locally/).

## Rodando

Com o ambiente ativado:

```
python app.py
```

O navegador abre em `http://127.0.0.1:8765`. Escolha um arquivo MP3, WAV, FLAC, M4A ou OGG de até 15 minutos e espere a separação terminar. Na primeira vez o modelo ainda precisa ser baixado, com 1,8 GB na opção Rápida e 4,1 GB na Melhor e na Máxima.

Para conhecer a mesa de som sem baixar nada, use a música de demonstração da tela inicial. Ela funciona até sem o PyTorch instalado.

Atalhos: espaço toca e pausa, as teclas de 1 a 4 tiram e devolvem cada faixa, e as setas pulam 5 segundos.

Se aparecer erro de memória, feche o que estiver usando a placa de vídeo ou escolha a opção Rápida. Para conferir se o PyTorch encontrou a placa:

```
python -c "import torch; print(torch.cuda.is_available())"
```

## Por dentro

O servidor é o `app.py`, em Python e sem framework. Ele recebe o áudio, processa uma música por vez e guarda o resultado na pasta `musicas`.

O resto acontece no navegador, com JavaScript puro e a Web Audio API. A parte mais interessante é a mudança de velocidade, em `static/velocidade.js`. Ela usa WSOLA, uma técnica que corta o áudio em janelas curtas e procura o melhor ponto para emendar uma na outra. Se cada faixa escolhesse seus próprios pontos, os instrumentos sairiam de sincronia, então o cálculo é feito na soma das quatro e vale para todas.

## Créditos

O Stem Fission é de Reuben Dunn, Labinot Polisi, Zhentian Qian, Jiahui Cheng e Gene-Ping Yang ([artigo](https://arxiv.org/abs/2612.27694)), com licença MIT. A fonte da interface é a [Poppins](https://fonts.google.com/specimen/Poppins), com licença OFL.

Este projeto não tem vínculo com a Meta.
