"""텔레그램 발송 서비스 테스트 — send_telegram
실행: python -m pytest tests/test_telegram.py -v
"""

from unittest.mock import MagicMock, patch

from services.telegram import send_telegram


@patch.dict("os.environ", {"TELEGRAM_ENABLED": "false"}, clear=False)
def test_send_telegram_disabled_returns_false():
    """TELEGRAM_ENABLED=false 면 발송 안 하고 False"""
    assert send_telegram("테스트") is False


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "", "TELEGRAM_CHAT_ID": "",
}, clear=False)
def test_send_telegram_no_credentials_returns_false():
    """토큰·chat_id 미설정이면 False"""
    assert send_telegram("테스트") is False


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_success(mock_post):
    """정상: requests.post 200 → True"""
    mock_post.return_value = MagicMock(status_code=200)
    assert send_telegram("테스트") is True
    mock_post.assert_called_once()
    url, kwargs = mock_post.call_args[0][0], mock_post.call_args[1]
    assert "bottok/sendMessage" in url
    assert kwargs["json"]["chat_id"] == "123"
    assert kwargs["json"]["text"] == "테스트"


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_default_no_parse_mode_key(mock_post):
    """호환 가드: parse_mode 인자 생략 시 payload 에 parse_mode 키 없음 (기존 평문 동작)"""
    mock_post.return_value = MagicMock(status_code=200)
    assert send_telegram("테스트") is True
    assert "parse_mode" not in mock_post.call_args[1]["json"]
    assert "link_preview_options" not in mock_post.call_args[1]["json"]  # 다른 알림 창구는 미리보기 동작 그대로


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_disable_link_preview_in_payload(mock_post):
    """disable_link_preview=True 면 Bot API 의 link_preview_options.is_disabled=true 가 본문에 들어간다."""
    mock_post.return_value = MagicMock(status_code=200)
    assert send_telegram("주소 https://2u.pe.kr", disable_link_preview=True) is True
    assert mock_post.call_args[1]["json"]["link_preview_options"] == {"is_disabled": True}
    assert "parse_mode" not in mock_post.call_args[1]["json"]


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_entities_in_payload(mock_post):
    """entities 는 그대로 본문에 실리고, 안 주면 키 자체가 없다(다른 알림 창구는 그대로)."""
    mock_post.return_value = MagicMock(status_code=200)
    marks = [{"type": "bold", "offset": 0, "length": 2}]
    assert send_telegram("제목", entities=marks) is True
    assert mock_post.call_args[1]["json"]["entities"] == marks
    assert send_telegram("제목") is True
    assert "entities" not in mock_post.call_args[1]["json"]


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_html_parse_mode_in_payload(mock_post):
    """정상: parse_mode="HTML" 주면 payload 에 parse_mode 키 포함"""
    mock_post.return_value = MagicMock(status_code=200)
    assert send_telegram("<b>테스트</b>", parse_mode="HTML") is True
    assert mock_post.call_args[1]["json"]["parse_mode"] == "HTML"


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_http_error_returns_false(mock_post):
    """엣지: requests.post 가 예외 → False (예외 전파 안 함)"""
    mock_post.side_effect = ConnectionError("network down")
    assert send_telegram("테스트") is False


@patch.dict("os.environ", {
    "TELEGRAM_ENABLED": "true", "TELEGRAM_BOT_TOKEN": "tok", "TELEGRAM_CHAT_ID": "123",
}, clear=False)
@patch("services.telegram.requests.post")
def test_send_telegram_non_200_returns_false(mock_post):
    """엣지: 200 아닌 응답 → False"""
    mock_post.return_value = MagicMock(status_code=400)
    assert send_telegram("테스트") is False
