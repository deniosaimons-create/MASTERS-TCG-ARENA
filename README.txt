MASTERS TCG — PACOTE INICIAL TCG ARENA

1. IDENTIFICADOR DAS CARTAS
- O SN da planilha é a chave do cards.json e o id de cada carta.
- A arte é referenciada como assets/SN.jpg (URL pública após hospedagem).
- O nome da carta é apenas o nome exibido; não é usado como identificador.

2. IMAGENS
- Coloque cada imagem em assets/<SN>.jpg.
- Adicione também assets/card-back.jpg para o verso padrão.
- Antes de publicar, substitua https://deniosaimons-create.github.io/MASTERS-TCG-ARENA/ em game.json e cards.json pela URL pública real da pasta.

3. DADOS PRESERVADOS
- A planilha forneceu 64 cartas com SN único.
- O campo pontos foi preservado como points; não foi convertido em ATK ou DEF.
- O nível foi preservado como level.
- O campo cost do TCG Arena foi definido como 0 porque a planilha não contém custo de recurso. Não representa nível nem pontos.
- Campos vazios ou marcados com '-' foram representados como null.

4. DECKS
- decks.json está como [] porque ainda não foi fornecida uma lista de decks iniciais.
- O construtor de decks está configurado para 60–80 cartas, máximo de 3 cópias por SN.

5. AUTOMAÇÃO
- game.json configura as regras nativas básicas, zonas, mão inicial, compra por turno e limite do deck.
- scripts.js é um ponto de partida; ainda não implementa automaticamente fases, combate, tributos, cadeia, efeitos ou vitória.
- O TCG Arena exige URLs públicas para os arquivos de jogo, cartas e imagens.
