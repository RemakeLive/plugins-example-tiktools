#[doc = " Wire contract for the textintel engine provider. This file is the input"]
#[doc = " to `cargo prebind export` and must contain exactly the exports module."]
#[::prebind::library(name = "textintel", version = 1)]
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
