// Migrated from TikTools-app c3136f36, src/web/shared/i18n/locales.
const messages = {
  "en": {
    "unavailable": "This version of TikTools does not provide access to the overlay editor.",
    "previewUnavailable": "This version of TikTools does not support widget preview.",
    "backupUnavailable": "This version of TikTools does not support cloud backup for widgets.",
    "title": "Overlays",
    "cancel": "Cancel",
    "cloud": "Cloud",
    "portablePackages": "Portable packages",
    "widgets": "Widgets",
    "documents": {
      "title": "Title",
      "new": "New widget",
      "kind": "Starter template",
      "template": "Template (Vue)",
      "behavior": "Behavior",
      "visibleMs": "Visible time (ms)",
      "comboTimeoutMs": "Combo timeout (ms)",
      "minDiamonds": "Minimum diamonds",
      "limit": "Maximum rows",
      "findOrCreate": "Find or create",
      "rankingId": "Ranking",
      "competitionId": "Competition (optional)",
      "delete": "Delete widget",
      "deleteMessage": "Delete the widget \"{name}\"? This cannot be undone.",
      "diagnostics": "Template problems",
      "empty": "No widgets yet. Create one from a starter template.",
      "insertProp": "Insert value",
      "saveFirst": "Save the widget to update OBS.",
      "backup": "Back up to cloud",
      "backedUp": "Backup saved.",
      "open": "Open",
      "scripted": "scripted",
      "scriptedWarning": "This widget contains a script. Review it before use.",
      "scriptNeedsGateway": "Scripted widgets preview through the gateway page. Start the Event Gateway, save the widget, and the preview loads here.",
      "duplicate": "Duplicate",
      "undo": "Undo",
      "redo": "Redo",
      "cut": "Cut",
      "copy": "Copy",
      "paste": "Paste",
      "previewSaved": "Preview: saved version",
      "previewUnsaved": "Preview: unsaved changes",
      "replay": "Replay",
      "pause": "Pause",
      "resume": "Resume"
    },
    "kinds": {
      "follow": {
        "name": "Follow alert",
        "description": "Shows a card every time a viewer follows the creator."
      },
      "gift": {
        "name": "Gift alert",
        "description": "Shows a card for every gift and folds streaks into one live alert."
      },
      "chat": {
        "name": "Chat overlay",
        "description": "A bottom-anchored live chat feed for the stream."
      },
      "share": {
        "name": "Share alert",
        "description": "Shows a card every time a viewer shares the LIVE."
      },
      "subscribe": {
        "name": "Subscribe alert",
        "description": "Shows a card every time a viewer subscribes."
      },
      "likes": {
        "name": "Top likes",
        "description": "A live leaderboard of the viewers with the most likes."
      },
      "ranking": {
        "name": "Ranking & competition",
        "description": "Any configured ranking as a list, bar, pie, donut, poll or roulette reveal."
      },
      "reveal": {
        "name": "Winner reveal",
        "description": "Shows the winner of a competition result."
      }
    },
    "gateway": {
      "integrations": "Integrations",
      "manage": "Manage Event Gateway",
      "find": "Find Event Gateway",
      "obsWidgets": "Browser-source widgets depend on Event Gateway for live events in OBS.",
      "title": "Event gateway",
      "refresh": "Refresh gateway status",
      "states": {
        "checking": "Checking…",
        "missing": "Event gateway plugin is not installed",
        "disabled": "Event gateway plugin is disabled",
        "stopped": "Event gateway is installed but not running",
        "starting": "Event gateway is starting…",
        "credential-unavailable": "No widget credential stored yet",
        "assets-missing": "Widget assets missing",
        "unreachable": "Event gateway is not answering",
        "ready": "Ready on port {port}"
      }
    },
    "source": {
      "title": "Browser source URL",
      "copy": "Copy URL",
      "changed": "Reopen the saved widget and check its ranking before copying.",
      "copied": "Copied"
    },
    "preview": {
      "title": "Preview"
    },
    "editor": {
      "resizeSidebar": "Resize sidebar",
      "resizeInspector": "Resize inspector",
      "save": "Save design",
      "saving": "Saving…",
      "saved": "Design saved.",
      "discardTitle": "Discard design changes?",
      "discardMessage": "Unsaved changes to the {name} will be lost.",
      "discardConfirm": "Discard"
    }
  },
  "es": {
    "unavailable": "Esta versión de TikTools no proporciona acceso al editor de overlays.",
    "previewUnavailable": "Esta versión de TikTools no admite la vista previa de widgets.",
    "backupUnavailable": "Esta versión de TikTools no permite guardar copias de los widgets en la nube.",
    "title": "Overlays",
    "cancel": "Cancelar",
    "cloud": "Cloud",
    "portablePackages": "Paquetes portátiles",
    "widgets": "Widgets",
    "documents": {
      "title": "Título",
      "new": "Nuevo widget",
      "kind": "Plantilla inicial",
      "template": "Plantilla (Vue)",
      "behavior": "Comportamiento",
      "visibleMs": "Tiempo visible (ms)",
      "comboTimeoutMs": "Espera del combo (ms)",
      "minDiamonds": "Diamantes mínimos",
      "limit": "Filas máximas",
      "findOrCreate": "Buscar o crear",
      "rankingId": "Ranking",
      "competitionId": "Competición (opcional)",
      "delete": "Eliminar widget",
      "deleteMessage": "¿Eliminar el widget «{name}»? Esta acción no se puede deshacer.",
      "diagnostics": "Problemas de la plantilla",
      "empty": "Todavía no hay widgets. Crea uno desde una plantilla inicial.",
      "insertProp": "Insertar valor",
      "saveFirst": "Guarda el widget para actualizar OBS.",
      "backup": "Respaldar en la nube",
      "backedUp": "Respaldo guardado.",
      "open": "Abrir",
      "scripted": "con script",
      "scriptedWarning": "Este widget contiene un script. Revísalo antes de usarlo.",
      "scriptNeedsGateway": "Los widgets con script se previsualizan en la página del gateway. Inicia el Event Gateway, guarda el widget y la vista previa cargará aquí.",
      "duplicate": "Duplicar",
      "undo": "Deshacer",
      "redo": "Rehacer",
      "cut": "Cortar",
      "copy": "Copiar",
      "paste": "Pegar",
      "previewSaved": "Vista previa: versión guardada",
      "previewUnsaved": "Vista previa: sin guardar",
      "replay": "Reproducir",
      "pause": "Pausar",
      "resume": "Reanudar"
    },
    "kinds": {
      "follow": {
        "name": "Alerta de seguidor",
        "description": "Muestra una tarjeta cada vez que alguien sigue al creador."
      },
      "gift": {
        "name": "Alerta de regalo",
        "description": "Muestra una tarjeta por cada regalo y agrupa las rachas en una sola alerta en vivo."
      },
      "chat": {
        "name": "Chat en pantalla",
        "description": "Un chat en directo anclado abajo para el stream."
      },
      "share": {
        "name": "Alerta de compartido",
        "description": "Muestra una tarjeta cada vez que alguien comparte el LIVE."
      },
      "subscribe": {
        "name": "Alerta de suscripción",
        "description": "Muestra una tarjeta cada vez que alguien se suscribe."
      },
      "likes": {
        "name": "Top de me gusta",
        "description": "Una tabla en vivo de los espectadores con más me gusta."
      },
      "ranking": {
        "name": "Ranking y competición",
        "description": "Cualquier ranking configurado como lista, barras, tarta, dona, encuesta o ruleta."
      },
      "reveal": {
        "name": "Revelación del ganador",
        "description": "Muestra el ganador de un resultado de competición."
      }
    },
    "gateway": {
      "integrations": "Integraciones",
      "manage": "Gestionar Event Gateway",
      "find": "Buscar Event Gateway",
      "obsWidgets": "Los widgets de fuente de navegador dependen de Event Gateway para recibir eventos en vivo en OBS.",
      "title": "Pasarela de eventos",
      "refresh": "Actualizar estado de la pasarela",
      "states": {
        "checking": "Comprobando…",
        "missing": "El plugin de pasarela de eventos no está instalado",
        "disabled": "El plugin de pasarela de eventos está desactivado",
        "stopped": "La pasarela de eventos está instalada pero no se está ejecutando",
        "starting": "La pasarela de eventos se está iniciando…",
        "credential-unavailable": "Aún no hay una credencial de widgets guardada",
        "assets-missing": "Faltan recursos de widgets",
        "unreachable": "La pasarela de eventos no responde",
        "ready": "Lista en el puerto {port}"
      }
    },
    "source": {
      "title": "URL de la fuente de navegador",
      "copy": "Copiar URL",
      "changed": "Vuelve a abrir el widget guardado y revisa su ranking antes de copiar.",
      "copied": "Copiada"
    },
    "preview": {
      "title": "Vista previa"
    },
    "editor": {
      "resizeSidebar": "Cambiar el ancho de la barra lateral",
      "resizeInspector": "Cambiar el ancho del inspector",
      "save": "Guardar diseño",
      "saving": "Guardando…",
      "saved": "Diseño guardado.",
      "discardTitle": "¿Descartar los cambios del diseño?",
      "discardMessage": "Se perderán los cambios sin guardar de {name}.",
      "discardConfirm": "Descartar"
    }
  },
  "fr": {
    "unavailable": "Cette version de TikTools ne donne pas accès à l’éditeur d’incrustations.",
    "previewUnavailable": "Cette version de TikTools ne prend pas en charge l’aperçu des widgets.",
    "backupUnavailable": "Cette version de TikTools ne permet pas de sauvegarder les widgets dans le cloud.",
    "title": "Incrustations",
    "cancel": "Annuler",
    "cloud": "Cloud",
    "portablePackages": "Paquets portables",
    "widgets": "Widgets",
    "documents": {
      "title": "Titre",
      "new": "Nouveau widget",
      "kind": "Modèle de départ",
      "template": "Modèle (Vue)",
      "behavior": "Comportement",
      "visibleMs": "Durée visible (ms)",
      "comboTimeoutMs": "Délai du combo (ms)",
      "minDiamonds": "Diamants minimums",
      "limit": "Lignes maximales",
      "findOrCreate": "Rechercher ou créer",
      "rankingId": "Classement",
      "competitionId": "Compétition (optionnel)",
      "delete": "Supprimer le widget",
      "deleteMessage": "Supprimer le widget « {name} » ? Cette action est irréversible.",
      "diagnostics": "Problèmes du modèle",
      "empty": "Aucun widget pour le moment. Créez-en un depuis un modèle de départ.",
      "insertProp": "Insérer une valeur",
      "saveFirst": "Enregistrez le widget pour mettre à jour OBS.",
      "backup": "Sauvegarder dans le cloud",
      "backedUp": "Sauvegarde enregistrée.",
      "open": "Ouvrir",
      "scripted": "avec script",
      "scriptedWarning": "Ce widget contient un script. Vérifiez-le avant utilisation.",
      "scriptNeedsGateway": "Les widgets avec script se prévisualisent via la page de la gateway. Démarrez l’Event Gateway, enregistrez le widget et l’aperçu se charge ici.",
      "duplicate": "Dupliquer",
      "undo": "Annuler",
      "redo": "Rétablir",
      "cut": "Couper",
      "copy": "Copier",
      "paste": "Coller",
      "previewSaved": "Aperçu : version enregistrée",
      "previewUnsaved": "Aperçu : modifications non enregistrées",
      "replay": "Rejouer",
      "pause": "Pause",
      "resume": "Reprendre"
    },
    "kinds": {
      "follow": {
        "name": "Alerte d’abonnement",
        "description": "Affiche une carte chaque fois qu’un spectateur suit le créateur."
      },
      "gift": {
        "name": "Alerte de cadeau",
        "description": "Affiche une carte pour chaque cadeau et regroupe les séries dans une seule alerte en direct."
      },
      "chat": {
        "name": "Superposition du chat",
        "description": "Un flux de chat en direct ancré en bas de la diffusion."
      },
      "share": {
        "name": "Alerte de partage",
        "description": "Affiche une carte chaque fois qu’un spectateur partage le LIVE."
      },
      "subscribe": {
        "name": "Alerte d’abonnement payant",
        "description": "Affiche une carte chaque fois qu’un spectateur s’abonne."
      },
      "likes": {
        "name": "Meilleurs « J’aime »",
        "description": "Un classement en direct des spectateurs qui ont le plus de « J’aime »."
      },
      "ranking": {
        "name": "Classement et concours",
        "description": "Tout classement configuré sous forme de liste, de barres, de camembert, d’anneau, de sondage ou de révélation par roulette."
      },
      "reveal": {
        "name": "Révélation du gagnant",
        "description": "Affiche le gagnant d’un résultat de compétition."
      }
    },
    "gateway": {
      "integrations": "Intégrations",
      "manage": "Gérer Event Gateway",
      "find": "Trouver Event Gateway",
      "obsWidgets": "Les widgets de source navigateur utilisent Event Gateway pour recevoir les événements en direct dans OBS.",
      "title": "Passerelle d’événements",
      "refresh": "Actualiser l’état de la passerelle",
      "states": {
        "checking": "Vérification…",
        "missing": "Le plugin de passerelle d’événements n’est pas installé",
        "disabled": "Le plugin de passerelle d’événements est désactivé",
        "stopped": "La passerelle d’événements est installée mais n’est pas en marche",
        "starting": "La passerelle d’événements démarre…",
        "credential-unavailable": "Aucun identifiant de widget enregistré pour l’instant",
        "assets-missing": "Ressources des widgets absentes",
        "unreachable": "La passerelle d’événements ne répond pas",
        "ready": "Prête sur le port {port}"
      }
    },
    "source": {
      "title": "URL de la source navigateur",
      "copy": "Copier l’URL",
      "changed": "Rouvrez le widget enregistré et vérifiez son classement avant de copier.",
      "copied": "Copié"
    },
    "preview": {
      "title": "Aperçu"
    },
    "editor": {
      "resizeSidebar": "Redimensionner la barre latérale",
      "resizeInspector": "Redimensionner l’inspecteur",
      "save": "Enregistrer le design",
      "saving": "Enregistrement…",
      "saved": "Design enregistré.",
      "discardTitle": "Annuler les modifications du design ?",
      "discardMessage": "Les modifications non enregistrées de {name} seront perdues.",
      "discardConfirm": "Abandonner les modifications"
    }
  },
  "ja": {
    "unavailable": "このバージョンの TikTools ではオーバーレイエディターを使用できません。",
    "previewUnavailable": "このバージョンの TikTools ではウィジェットをプレビューできません。",
    "backupUnavailable": "このバージョンの TikTools ではウィジェットをクラウドにバックアップできません。",
    "title": "オーバーレイ",
    "cancel": "キャンセル",
    "cloud": "クラウド",
    "portablePackages": "ポータブルパッケージ",
    "widgets": "ウィジェット",
    "documents": {
      "title": "タイトル",
      "new": "新規ウィジェット",
      "kind": "スターターテンプレート",
      "template": "テンプレート (Vue)",
      "behavior": "動作",
      "visibleMs": "表示時間 (ms)",
      "comboTimeoutMs": "コンボの待ち時間 (ms)",
      "minDiamonds": "最小ダイヤモンド数",
      "limit": "最大行数",
      "findOrCreate": "検索または作成",
      "rankingId": "ランキング",
      "competitionId": "コンペティション (任意)",
      "delete": "ウィジェットを削除",
      "deleteMessage": "ウィジェット「{name}」を削除しますか？この操作は取り消せません。",
      "diagnostics": "テンプレートの問題",
      "empty": "ウィジェットはまだありません。スターターテンプレートから作成してください。",
      "insertProp": "値を挿入",
      "saveFirst": "ウィジェットを保存して OBS に反映してください。",
      "backup": "クラウドにバックアップ",
      "backedUp": "バックアップを保存しました。",
      "open": "開く",
      "scripted": "スクリプト付き",
      "scriptedWarning": "このウィジェットにはスクリプトが含まれています。使用前に確認してください。",
      "scriptNeedsGateway": "スクリプト付きウィジェットはゲートウェイのページでプレビューされます。Event Gateway を起動し、ウィジェットを保存すると、ここにプレビューが読み込まれます。",
      "duplicate": "複製",
      "undo": "元に戻す",
      "redo": "やり直す",
      "cut": "切り取り",
      "copy": "コピー",
      "paste": "貼り付け",
      "previewSaved": "プレビュー：保存済み",
      "previewUnsaved": "プレビュー：未保存",
      "replay": "再生",
      "pause": "一時停止",
      "resume": "再開"
    },
    "kinds": {
      "follow": {
        "name": "フォロー通知",
        "description": "視聴者がクリエイターをフォローするたびにカードを表示します。"
      },
      "gift": {
        "name": "ギフト通知",
        "description": "ギフトごとにカードを表示し、連続ギフトを1つのライブ通知にまとめます。"
      },
      "chat": {
        "name": "チャットオーバーレイ",
        "description": "配信画面の下部に固定したライブチャットフィードです。"
      },
      "share": {
        "name": "シェア通知",
        "description": "視聴者がLIVEをシェアするたびにカードを表示します。"
      },
      "subscribe": {
        "name": "サブスク通知",
        "description": "視聴者がサブスクライブするたびにカードを表示します。"
      },
      "likes": {
        "name": "いいね上位",
        "description": "いいねが多い視聴者のリアルタイムランキングです。"
      },
      "ranking": {
        "name": "ランキングとコンテスト",
        "description": "設定済みのランキングを、リスト、棒、円、ドーナツ、投票、ルーレットの結果発表で表示します。"
      },
      "reveal": {
        "name": "勝者発表",
        "description": "コンペティション結果の勝者を表示します。"
      }
    },
    "gateway": {
      "integrations": "連携",
      "manage": "Event Gateway を管理",
      "find": "Event Gateway を探す",
      "obsWidgets": "ブラウザーソースのウィジェットが OBS でライブイベントを受け取るには Event Gateway が必要です。",
      "title": "イベントゲートウェイ",
      "refresh": "ゲートウェイの状態を更新",
      "states": {
        "checking": "確認中…",
        "missing": "イベントゲートウェイプラグインがインストールされていません",
        "disabled": "イベントゲートウェイプラグインが無効です",
        "stopped": "イベントゲートウェイはインストール済みですが、実行されていません",
        "starting": "イベントゲートウェイを起動中…",
        "credential-unavailable": "ウィジェットの認証情報はまだ保存されていません",
        "assets-missing": "ウィジェットのアセットがありません",
        "unreachable": "イベントゲートウェイが応答していません",
        "ready": "ポート{port}で準備完了"
      }
    },
    "source": {
      "title": "ブラウザーソースのURL",
      "copy": "URLをコピー",
      "changed": "保存したウィジェットを開き直し、ランキングを確認してからコピーしてください。",
      "copied": "コピーしました"
    },
    "preview": {
      "title": "プレビュー"
    },
    "editor": {
      "resizeSidebar": "サイドバーの幅を変更",
      "resizeInspector": "インスペクターの幅を変更",
      "save": "デザインを保存",
      "saving": "保存中…",
      "saved": "デザインを保存しました。",
      "discardTitle": "デザインの変更を破棄しますか？",
      "discardMessage": "{name}の未保存の変更は失われます。",
      "discardConfirm": "破棄"
    }
  },
  "pt": {
    "unavailable": "Esta versão do TikTools não oferece acesso ao editor de sobreposições.",
    "previewUnavailable": "Esta versão do TikTools não permite pré-visualizar widgets.",
    "backupUnavailable": "Esta versão do TikTools não permite fazer backup de widgets na nuvem.",
    "title": "Sobreposições",
    "cancel": "Cancelar",
    "cloud": "Cloud",
    "portablePackages": "Pacotes portáteis",
    "widgets": "Widgets",
    "documents": {
      "title": "Título",
      "new": "Novo widget",
      "kind": "Modelo inicial",
      "template": "Modelo (Vue)",
      "behavior": "Comportamento",
      "visibleMs": "Tempo visível (ms)",
      "comboTimeoutMs": "Espera do combo (ms)",
      "minDiamonds": "Diamantes mínimos",
      "limit": "Linhas máximas",
      "findOrCreate": "Encontrar ou criar",
      "rankingId": "Ranking",
      "competitionId": "Competição (opcional)",
      "delete": "Excluir widget",
      "deleteMessage": "Excluir o widget “{name}”? Esta ação não pode ser desfeita.",
      "diagnostics": "Problemas do modelo",
      "empty": "Ainda não há widgets. Crie um a partir de um modelo inicial.",
      "insertProp": "Inserir valor",
      "saveFirst": "Salve o widget para atualizar o OBS.",
      "backup": "Fazer backup na nuvem",
      "backedUp": "Backup salvo.",
      "open": "Abrir",
      "scripted": "com script",
      "scriptedWarning": "Este widget contém um script. Revise-o antes de usar.",
      "scriptNeedsGateway": "Widgets com script são pré-visualizados na página do gateway. Inicie o Event Gateway, salve o widget e a pré-visualização carrega aqui.",
      "duplicate": "Duplicar",
      "undo": "Desfazer",
      "redo": "Refazer",
      "cut": "Recortar",
      "copy": "Copiar",
      "paste": "Colar",
      "previewSaved": "Prévia: versão salva",
      "previewUnsaved": "Prévia: não salva",
      "replay": "Reproduzir",
      "pause": "Pausar",
      "resume": "Retomar"
    },
    "kinds": {
      "follow": {
        "name": "Alerta de seguidor",
        "description": "Mostra um cartão sempre que um espectador segue o criador."
      },
      "gift": {
        "name": "Alerta de presente",
        "description": "Mostra um cartão para cada presente e agrupa sequências em um único alerta ao vivo."
      },
      "chat": {
        "name": "Sobreposição do chat",
        "description": "Um feed de chat ao vivo ancorado na parte inferior da transmissão."
      },
      "share": {
        "name": "Alerta de compartilhamento",
        "description": "Mostra um cartão sempre que um espectador compartilha a LIVE."
      },
      "subscribe": {
        "name": "Alerta de assinatura",
        "description": "Mostra um cartão sempre que um espectador assina."
      },
      "likes": {
        "name": "Principais curtidas",
        "description": "Uma classificação ao vivo dos espectadores com mais curtidas."
      },
      "ranking": {
        "name": "Ranking e competição",
        "description": "Qualquer ranking configurado como lista, barras, pizza, rosca, enquete ou revelação de roleta."
      },
      "reveal": {
        "name": "Revelação do vencedor",
        "description": "Mostra o vencedor de um resultado de competição."
      }
    },
    "gateway": {
      "integrations": "Integrações",
      "manage": "Gerenciar Event Gateway",
      "find": "Procurar Event Gateway",
      "obsWidgets": "Os widgets de fonte de navegador dependem do Event Gateway para receber eventos ao vivo no OBS.",
      "title": "Gateway de eventos",
      "refresh": "Atualizar status do gateway",
      "states": {
        "checking": "Verificando…",
        "missing": "O plugin de gateway de eventos não está instalado",
        "disabled": "O plugin de gateway de eventos está desativado",
        "stopped": "O gateway de eventos está instalado, mas não em execução",
        "starting": "O gateway de eventos está iniciando…",
        "credential-unavailable": "Nenhuma credencial de widget armazenada ainda",
        "assets-missing": "Recursos dos widgets ausentes",
        "unreachable": "O gateway de eventos não está respondendo",
        "ready": "Pronto na porta {port}"
      }
    },
    "source": {
      "title": "URL da fonte do navegador",
      "copy": "Copiar URL",
      "changed": "Reabra o widget salvo e confira o ranking antes de copiar.",
      "copied": "Copiado"
    },
    "preview": {
      "title": "Pré-visualização"
    },
    "editor": {
      "resizeSidebar": "Redimensionar a barra lateral",
      "resizeInspector": "Redimensionar o inspetor",
      "save": "Salvar design",
      "saving": "Salvando…",
      "saved": "Design salvo.",
      "discardTitle": "Descartar alterações do design?",
      "discardMessage": "As alterações não salvas em {name} serão perdidas.",
      "discardConfirm": "Descartar"
    }
  },
  "zh": {
    "unavailable": "此版本的 TikTools 不支持访问叠加层编辑器。",
    "previewUnavailable": "此版本的 TikTools 不支持预览小组件。",
    "backupUnavailable": "此版本的 TikTools 不支持将小组件备份到云端。",
    "title": "叠加层",
    "cancel": "取消",
    "cloud": "云端",
    "portablePackages": "便携包",
    "widgets": "组件",
    "documents": {
      "title": "标题",
      "new": "新建组件",
      "kind": "入门模板",
      "template": "模板 (Vue)",
      "behavior": "行为",
      "visibleMs": "显示时间 (毫秒)",
      "comboTimeoutMs": "连击等待 (毫秒)",
      "minDiamonds": "最低钻石",
      "limit": "最大行数",
      "findOrCreate": "查找或创建",
      "rankingId": "排行榜",
      "competitionId": "比赛 (可选)",
      "delete": "删除组件",
      "deleteMessage": "删除组件“{name}”？此操作无法撤销。",
      "diagnostics": "模板问题",
      "empty": "尚无组件。从入门模板创建一个。",
      "insertProp": "插入值",
      "saveFirst": "保存小组件以更新 OBS。",
      "backup": "备份到云端",
      "backedUp": "备份已保存。",
      "open": "打开",
      "scripted": "含脚本",
      "scriptedWarning": "此小组件包含脚本。请在使用前检查脚本。",
      "scriptNeedsGateway": "带脚本的部件通过网关页面预览。请启动 Event Gateway 并保存部件，预览将在这里加载。",
      "duplicate": "复制",
      "undo": "撤销",
      "redo": "重做",
      "cut": "剪切",
      "copy": "复制",
      "paste": "粘贴",
      "previewSaved": "预览：已保存版本",
      "previewUnsaved": "预览：未保存更改",
      "replay": "重播",
      "pause": "暂停",
      "resume": "继续"
    },
    "kinds": {
      "follow": {
        "name": "关注提醒",
        "description": "每当观众关注主播时显示卡片。"
      },
      "gift": {
        "name": "礼物提醒",
        "description": "每次收到礼物时显示卡片，并将连送合并为一条实时提醒。"
      },
      "chat": {
        "name": "聊天叠加层",
        "description": "固定在直播画面底部的实时聊天动态。"
      },
      "share": {
        "name": "分享提醒",
        "description": "每当观众分享直播时显示卡片。"
      },
      "subscribe": {
        "name": "订阅提醒",
        "description": "每当观众订阅时显示卡片。"
      },
      "likes": {
        "name": "点赞榜",
        "description": "点赞最多的观众实时排行榜。"
      },
      "ranking": {
        "name": "排名与竞赛",
        "description": "将配置好的排名显示为列表、条形图、饼图、环形图、投票或转盘揭晓。"
      },
      "reveal": {
        "name": "获胜者揭晓",
        "description": "显示比赛结果的获胜者。"
      }
    },
    "gateway": {
      "integrations": "集成",
      "manage": "管理 Event Gateway",
      "find": "查找 Event Gateway",
      "obsWidgets": "浏览器源小组件依赖 Event Gateway 在 OBS 中接收实时事件。",
      "title": "事件网关",
      "refresh": "刷新网关状态",
      "states": {
        "checking": "正在检查…",
        "missing": "未安装事件网关插件",
        "disabled": "事件网关插件已禁用",
        "stopped": "事件网关已安装但未运行",
        "starting": "事件网关正在启动…",
        "credential-unavailable": "尚未存储组件凭据",
        "assets-missing": "缺少组件资源",
        "unreachable": "事件网关无响应",
        "ready": "已就绪，端口 {port}"
      }
    },
    "source": {
      "title": "浏览器源 URL",
      "copy": "复制 URL",
      "changed": "请重新打开已保存的组件并检查排名，然后再复制。",
      "copied": "已复制"
    },
    "preview": {
      "title": "预览"
    },
    "editor": {
      "resizeSidebar": "调整侧边栏宽度",
      "resizeInspector": "调整检查器宽度",
      "save": "保存设计",
      "saving": "正在保存…",
      "saved": "设计已保存。",
      "discardTitle": "丢弃设计更改？",
      "discardMessage": "对 {name} 未保存的更改将丢失。",
      "discardConfirm": "丢弃"
    }
  }
};

export function stringsFor(locale: string) {
  const lang = locale.toLowerCase().split(/[-_]/)[0];
  return lang && Object.hasOwn(messages, lang) ? messages[lang as keyof typeof messages] : messages.en;
}
