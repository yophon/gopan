package xyz.yophon.gopan.feature.preview

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class RecognizedTextTest {
    @Test
    fun splitsDescriptionAndBody() {
        assertThat(splitRecognized("一张发票的照片\n发票号码 88886666\n金额 128.00 元"))
            .isEqualTo("一张发票的照片" to "发票号码 88886666\n金额 128.00 元")
        // 只有描述(图里没有字)
        assertThat(splitRecognized("两只猫在沙发上")).isEqualTo("两只猫在沙发上" to "")
        // Windows 换行和首尾空白
        assertThat(splitRecognized(" 截图 \r\n\r\n报错:连接超时\r\n")).isEqualTo("截图" to "报错:连接超时")
    }
}
