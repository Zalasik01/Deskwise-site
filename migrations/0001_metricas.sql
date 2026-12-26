-- Uma linha por combinação diária. Sem identificadores de visitante ou URL completa.
create table metricas (
    dia text not null,
    pagina text not null,
    origem text not null,
    dispositivo text not null,
    visualizacoes integer not null default 0,
    contatos integer not null default 0,
    primary key (dia, pagina, origem, dispositivo)
) without rowid;
