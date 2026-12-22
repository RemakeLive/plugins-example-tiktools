#[doc = " Wire contract for the textintel engine provider. This file is the input"]
#[doc = " to `cargo prebind export` and must contain exactly the exports module."]
pub trait TextIntel {
    #[doc = " Build or replace the engine for one mode (`default`,"]
    #[doc = " `production-local-lite`, `production-local`)."]
    fn build_engine(&mut self, mode: ::std::string::String) -> ::prebind::Result<()>;
    #[doc = " Analyze one collapsed comment input and render the stable annotation."]
    fn analyze_comment(&mut self, input: ::std::string::String, truncated: ::core::primitive::bool, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String>;
    #[doc = " Analyze one collapsed nickname input and render the stable annotation."]
    fn analyze_nickname(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String>;
    #[doc = " Analyze one collapsed handle input and render the stable annotation."]
    fn analyze_handle(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String>;
    #[doc = " Engine API version used by the provider-native payload."]
    fn api_version(&mut self) -> ::prebind::Result<::std::string::String>;
}

pub struct TextIntelClient(::prebind::Runtime, [u32; 5]);

impl TextIntelClient {
    pub fn resolve(runtime: ::prebind::Runtime) -> ::prebind::Result<Self> {
        let ids = runtime.bind("{\"name\":\"textintel\",\"version\":1,\"methods\":[{\"name\":\"analyze_comment\",\"params\":[{\"name\":\"input\",\"ty\":{\"kind\":\"string\"}},{\"name\":\"settings_json\",\"ty\":{\"kind\":\"string\"}},{\"name\":\"truncated\",\"ty\":{\"kind\":\"bool\"}}],\"output\":{\"kind\":\"string\"}},{\"name\":\"analyze_handle\",\"params\":[{\"name\":\"input\",\"ty\":{\"kind\":\"string\"}},{\"name\":\"settings_json\",\"ty\":{\"kind\":\"string\"}}],\"output\":{\"kind\":\"string\"}},{\"name\":\"analyze_nickname\",\"params\":[{\"name\":\"input\",\"ty\":{\"kind\":\"string\"}},{\"name\":\"settings_json\",\"ty\":{\"kind\":\"string\"}}],\"output\":{\"kind\":\"string\"}},{\"name\":\"api_version\",\"params\":[],\"output\":{\"kind\":\"string\"}},{\"name\":\"build_engine\",\"params\":[{\"name\":\"mode\",\"ty\":{\"kind\":\"string\"}}],\"output\":{\"kind\":\"unit\"}}]}", ["build_engine", "analyze_comment", "analyze_nickname", "analyze_handle", "api_version"])?;
        Ok(Self(runtime, ids))
    }

    pub fn runtime_mut(&mut self) -> &mut ::prebind::Runtime { &mut self.0 }

    #[doc = " Build or replace the engine for one mode (`default`,"]
    #[doc = " `production-local-lite`, `production-local`)."]
pub fn build_engine(&mut self, mode: ::std::string::String) -> ::prebind::Result<()> { self.0.invoke(self.1[0], false, |__prebind_writer| {
__prebind_writer.array(1)?;
::prebind::codec::Wire::encode(&mode, __prebind_writer)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn build_engine_ref(&mut self, mode: &str) -> ::prebind::Result<()> { self.0.invoke(self.1[0], false, |__prebind_writer| {
__prebind_writer.array(1)?;
__prebind_writer.text(mode)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn build_engine_many(&mut self, calls: ::std::vec::Vec<(::std::string::String,)>) -> ::prebind::Result<::std::vec::Vec<()>> {
    let count = calls.len();
    self.0.invoke(self.1[0], true, |w| {
        w.batch(count)?;
        for (f0,) in calls {
w.array(1)?;
::prebind::codec::Wire::encode(&f0, w)?;
} Ok(()) }, |r| r.batch(count)) }
    #[doc = " Analyze one collapsed comment input and render the stable annotation."]
pub fn analyze_comment(&mut self, input: ::std::string::String, truncated: ::core::primitive::bool, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[1], false, |__prebind_writer| {
__prebind_writer.array(3)?;
::prebind::codec::Wire::encode(&input, __prebind_writer)?;
::prebind::codec::Wire::encode(&settings_json, __prebind_writer)?;
::prebind::codec::Wire::encode(&truncated, __prebind_writer)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_comment_ref(&mut self, input: &str, truncated: ::core::primitive::bool, settings_json: &str) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[1], false, |__prebind_writer| {
__prebind_writer.array(3)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
::prebind::codec::Wire::encode(&truncated, __prebind_writer)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_comment_into(&mut self, input: &str, truncated: ::core::primitive::bool, settings_json: &str, __prebind_output: &mut ::std::string::String) -> ::prebind::Result<()> { self.0.invoke(self.1[1], false, |__prebind_writer| {
__prebind_writer.array(3)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
::prebind::codec::Wire::encode(&truncated, __prebind_writer)?;
Ok(())
}, |reader| { let value = reader.text()?; reader.end()?; __prebind_output.clear(); __prebind_output.push_str(value); Ok(()) }) }
pub fn analyze_comment_many(&mut self, calls: ::std::vec::Vec<(::std::string::String, ::core::primitive::bool, ::std::string::String)>) -> ::prebind::Result<::std::vec::Vec<::std::string::String>> {
    let count = calls.len();
    self.0.invoke(self.1[1], true, |w| {
        w.batch(count)?;
        for (f0, f1, f2,) in calls {
w.array(3)?;
::prebind::codec::Wire::encode(&f0, w)?;
::prebind::codec::Wire::encode(&f2, w)?;
::prebind::codec::Wire::encode(&f1, w)?;
} Ok(()) }, |r| r.batch(count)) }
    #[doc = " Analyze one collapsed nickname input and render the stable annotation."]
pub fn analyze_nickname(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[2], false, |__prebind_writer| {
__prebind_writer.array(2)?;
::prebind::codec::Wire::encode(&input, __prebind_writer)?;
::prebind::codec::Wire::encode(&settings_json, __prebind_writer)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_nickname_ref(&mut self, input: &str, settings_json: &str) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[2], false, |__prebind_writer| {
__prebind_writer.array(2)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_nickname_into(&mut self, input: &str, settings_json: &str, __prebind_output: &mut ::std::string::String) -> ::prebind::Result<()> { self.0.invoke(self.1[2], false, |__prebind_writer| {
__prebind_writer.array(2)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
Ok(())
}, |reader| { let value = reader.text()?; reader.end()?; __prebind_output.clear(); __prebind_output.push_str(value); Ok(()) }) }
pub fn analyze_nickname_many(&mut self, calls: ::std::vec::Vec<(::std::string::String, ::std::string::String)>) -> ::prebind::Result<::std::vec::Vec<::std::string::String>> {
    let count = calls.len();
    self.0.invoke(self.1[2], true, |w| {
        w.batch(count)?;
        for (f0, f1,) in calls {
w.array(2)?;
::prebind::codec::Wire::encode(&f0, w)?;
::prebind::codec::Wire::encode(&f1, w)?;
} Ok(()) }, |r| r.batch(count)) }
    #[doc = " Analyze one collapsed handle input and render the stable annotation."]
pub fn analyze_handle(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[3], false, |__prebind_writer| {
__prebind_writer.array(2)?;
::prebind::codec::Wire::encode(&input, __prebind_writer)?;
::prebind::codec::Wire::encode(&settings_json, __prebind_writer)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_handle_ref(&mut self, input: &str, settings_json: &str) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[3], false, |__prebind_writer| {
__prebind_writer.array(2)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
Ok(())
}, ::prebind::codec::Wire::decode) }
pub fn analyze_handle_into(&mut self, input: &str, settings_json: &str, __prebind_output: &mut ::std::string::String) -> ::prebind::Result<()> { self.0.invoke(self.1[3], false, |__prebind_writer| {
__prebind_writer.array(2)?;
__prebind_writer.text(input)?;
__prebind_writer.text(settings_json)?;
Ok(())
}, |reader| { let value = reader.text()?; reader.end()?; __prebind_output.clear(); __prebind_output.push_str(value); Ok(()) }) }
pub fn analyze_handle_many(&mut self, calls: ::std::vec::Vec<(::std::string::String, ::std::string::String)>) -> ::prebind::Result<::std::vec::Vec<::std::string::String>> {
    let count = calls.len();
    self.0.invoke(self.1[3], true, |w| {
        w.batch(count)?;
        for (f0, f1,) in calls {
w.array(2)?;
::prebind::codec::Wire::encode(&f0, w)?;
::prebind::codec::Wire::encode(&f1, w)?;
} Ok(()) }, |r| r.batch(count)) }
    #[doc = " Engine API version used by the provider-native payload."]
pub fn api_version(&mut self) -> ::prebind::Result<::std::string::String> { self.0.invoke(self.1[4], false, |__prebind_writer| {
::prebind::codec::Wire::encode(&(), __prebind_writer)
}, ::prebind::codec::Wire::decode) }
pub fn api_version_into(&mut self, __prebind_output: &mut ::std::string::String) -> ::prebind::Result<()> { self.0.invoke(self.1[4], false, |__prebind_writer| {
::prebind::codec::Wire::encode(&(), __prebind_writer)
}, |reader| { let value = reader.text()?; reader.end()?; __prebind_output.clear(); __prebind_output.push_str(value); Ok(()) }) }
pub fn api_version_many(&mut self, calls: ::std::vec::Vec<()>) -> ::prebind::Result<::std::vec::Vec<::std::string::String>> {
    let count = calls.len();
    self.0.invoke(self.1[4], true, |w| {
        w.batch(count)?;
        for () in calls {
::prebind::codec::Wire::encode(&(), w)?;
} Ok(()) }, |r| r.batch(count)) }
}

impl TextIntel for TextIntelClient {
    fn build_engine(&mut self, mode: ::std::string::String) -> ::prebind::Result<()> { Self::build_engine(self, mode) }
    fn analyze_comment(&mut self, input: ::std::string::String, truncated: ::core::primitive::bool, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { Self::analyze_comment(self, input, truncated, settings_json) }
    fn analyze_nickname(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { Self::analyze_nickname(self, input, settings_json) }
    fn analyze_handle(&mut self, input: ::std::string::String, settings_json: ::std::string::String) -> ::prebind::Result<::std::string::String> { Self::analyze_handle(self, input, settings_json) }
    fn api_version(&mut self) -> ::prebind::Result<::std::string::String> { Self::api_version(self) }
}
