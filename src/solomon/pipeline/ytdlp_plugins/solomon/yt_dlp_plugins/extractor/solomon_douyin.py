"""Douyin session request adapter for Solomon.

Request construction follows yt-dlp PR #17826 (Unlicense):
https://github.com/yt-dlp/yt-dlp/pull/17826
Only uses an existing user's cookies; no synthetic cookies or challenge solver.
"""
import hashlib
import time
from urllib.parse import urlencode

from yt_dlp.extractor.tiktok import DouyinIE as BaseDouyinIE
from yt_dlp.utils import ExtractorError


class SolomonDouyinIE(BaseDouyinIE):
    IE_NAME = 'douyin:solomon-session'

    def _real_extract(self, url):
        video_id = self._match_id(url)
        cookies = self._get_cookies(self._WEBPAGE_HOST)
        uifid = next((cookies[name].value for name in
                      ('UIFID', 'UIFID_TEMP', 'uifid', 'uifid_temp', 'UIFIDTEMP', 'uifidtemp')
                      if name in cookies and cookies[name].value), None)
        if not uifid:
            raise ExtractorError('Douyin 会话缺少 UIFID；请更新 DOUYIN_COOKIES_FILE 指定的浏览器 Cookie 文件', expected=True)
        timestamp = str(int(time.time()))
        query = {'aweme_id': video_id, 'aid': 6383, 'uifid': uifid, 'timestamp': timestamp}
        payload = f'{uifid}_{timestamp}_A96D855A08C0A9707F8BEF0D9A527E4E_{urlencode(query)}'
        query['x-secsdk-web-signature'] = hashlib.md5(payload.encode()).hexdigest()
        response = self._download_json(
            'https://www.douyin.com/aweme/v1/web/aweme/detail/', video_id,
            note='Downloading Douyin detail with existing browser session',
            query=query, headers={'Referer': self._WEBPAGE_HOST}, fatal=False)
        detail = (response or {}).get('aweme_detail')
        if not isinstance(detail, dict):
            raise ExtractorError('Douyin 详情接口未返回视频；请求适配或会话可能已失效，未执行下载', expected=True)
        if str(detail.get('aweme_id')) != video_id:
            raise ExtractorError('Douyin 返回的视频 ID 与目标不符，已停止以避免误入库', expected=True)
        info = self._parse_aweme_video_app(detail)
        return {**info, 'http_headers': {**info.get('http_headers', {}), 'Referer': self._WEBPAGE_HOST}}
